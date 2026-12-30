//! Fenêtres du fond, une par écran, et cadence de rendu. L'extension les range derrière toutes les autres.
use super::{Ordre, rendu::{Active, Carte}, scene::Scene};
use raw_window_handle::{RawDisplayHandle, RawWindowHandle, WaylandDisplayHandle, WaylandWindowHandle};
use smithay_client_toolkit::{
    compositor::{CompositorHandler, CompositorState, Region},
    delegate_compositor, delegate_output, delegate_pointer, delegate_presentation_time, delegate_registry, delegate_seat, delegate_simple, delegate_xdg_shell, delegate_xdg_window,
    output::{OutputHandler, OutputInfo, OutputState},
    reexports::{csd_frame::WindowState, calloop::{EventLoop, channel::{Channel, Event}}, calloop_wayland_source::WaylandSource},
    presentation_time::{PresentTime, PresentationTimeHandler, PresentationTimeState},
    registry::{ProvidesRegistryState, RegistryState, SimpleGlobal},
    registry_handlers,
    seat::{Capability, SeatHandler, SeatState, pointer::{PointerEvent, PointerEventKind, PointerHandler, cursor_shape::CursorShapeManager}},
    shell::{WaylandSurface, xdg::{XdgShell, window::{Window, WindowConfigure, WindowDecorations, WindowHandler}}},
};
use std::{collections::VecDeque, ptr::NonNull, sync::Arc, time::{Duration, Instant}};
use wayland_client::{Connection, Dispatch, Proxy, QueueHandle, WEnum, globals::registry_queue_init, protocol::{wl_output, wl_pointer, wl_seat, wl_surface}};
use wayland_protocols::wp::{presentation_time::client::wp_presentation_feedback::{Kind, WpPresentationFeedback}, cursor_shape::v1::client::wp_cursor_shape_device_v1::{Shape, WpCursorShapeDeviceV1}, viewporter::client::{wp_viewport::{self, WpViewport}, wp_viewporter::WpViewporter}};

/// Images par seconde au plus, quand la puce de l'écran doit dessiner elle-même (BUREAU_IPS).
static CADENCE: std::sync::LazyLock<Option<f64>> = std::sync::LazyLock::new(|| std::env::var("BUREAU_IPS").ok()?.parse().ok().filter(|n| *n > 0.));
/// Au calme, l'écran n'a pas besoin de plus d'images que cela : un écran à 165 Hz en montre une sur trois.
const CALME: f64 = 1. / 60.;
const OUVERTURE: f64 = 0.9;

/// La prise Wayland, pour raccrocher d'un coup à l'arrêt.
static PRISE: std::sync::OnceLock<std::os::fd::OwnedFd> = std::sync::OnceLock::new();
/// Les fenêtres du fond disparaissent tout de suite, sans attendre que le pilote de la carte ait rendu sa mémoire.
pub fn ferme() { if let Some(p) = PRISE.get() { let _ = rustix::net::shutdown(p, rustix::net::Shutdown::Both); } }

struct Ecran {
    // la surface graphique doit disparaître avant la surface Wayland
    gpu: wgpu::Surface<'static>,
    fenetre: Window,
    vue: WpViewport,
    sortie: wl_output::WlOutput,
    /// taille à l'écran, en unités logiques, et taille réelle de l'image, en pixels
    taille: (u32, u32),
    pixels: (u32, u32),
    regle: (u32, u32),
    /// durée d'un passage de l'écran, en secondes
    passage: f64,
    /// GNOME prévient quand plus rien de la fenêtre n'est visible
    cache: bool,
    pret: bool,
    sale: bool,
    dernier: Instant,
}

/// Compte rendu de la cadence (BUREAU_BILAN) : ce que l'écran a vraiment montré, et de combien le mouvement s'écarte du temps réel d'une image à l'autre.
struct Bilan { depuis: Instant, temps: PresentationTimeState, envoyees: VecDeque<f64>, vu: Option<(f64, f64)>, montrees: u32, jetees: u32, trous: u32, pire: f64, ecarts: Vec<f64>, calcul: f64 }
impl Bilan {
    fn montre(&mut self, quand: f64) {
        let Some(t) = self.envoyees.pop_front() else { return };
        self.montrees += 1;
        if let Some((q, a)) = self.vu.replace((quand, t)) {
            let d = quand - q;
            if d > 0.025 { self.trous += 1; }
            self.pire = self.pire.max(d);
            self.ecarts.push(((t - a) - d).abs() * 1000.);
        }
    }
    fn dit(&mut self) {
        let s = self.depuis.elapsed().as_secs_f64();
        if s < 2. { return; }
        self.ecarts.sort_by(f64::total_cmp);
        let q = |x: f64| self.ecarts.get((x * self.ecarts.len() as f64) as usize).copied().unwrap_or(0.);
        eprintln!("fond : {:.1} images/s montrées, {} jetées, {} trous (pire {:.1} ms), saccade méd {:.2} p95 {:.2} max {:.2} ms, calcul {:.2} ms", self.montrees as f64 / s, self.jetees, self.trous, self.pire * 1000., q(0.5), q(0.95), self.ecarts.last().copied().unwrap_or(0.), self.calcul * 1000. / self.montrees.max(1) as f64);
        (self.depuis, self.montrees, self.jetees, self.trous, self.pire, self.calcul) = (Instant::now(), 0, 0, 0, 0., 0.);
        self.ecarts.clear();
    }
}

struct Fond {
    registre: RegistryState,
    sorties: OutputState,
    sieges: SeatState,
    compositeur: CompositorState,
    coquille: XdgShell,
    vues: SimpleGlobal<WpViewporter, 1>,
    formes: Option<CursorShapeManager>,
    pointeur: Option<(wl_pointer::WlPointer, Option<WpCursorShapeDeviceV1>)>,
    conn: Connection,
    qh: QueueHandle<Fond>,
    instance: wgpu::Instance,
    carte: Option<Arc<Carte>>,
    ecrans: Vec<Ecran>,
    scenes: Vec<Active>,
    attente: Option<(String, f64, f64)>,
    voulu: String,
    /// temps écoulé et centre du cercle par lequel un nouveau fond apparaît
    ouvre: Option<(f64, f64, f64)>,
    anime: bool,
    pause: bool,
    t: f64,
    horloge: Instant,
    /// temps réel que le mouvement doit encore rattraper
    retard: f64,
    souris: (f64, f64),
    cible: (f64, f64),
    bouge: Instant,
    bilan: Option<Bilan>,
}

pub fn boucle(ordres: Channel<Ordre>) -> Result<(), Box<dyn std::error::Error>> {
    let conn = Connection::connect_to_env()?;
    if let Ok(p) = conn.backend().poll_fd().try_clone_to_owned() { let _ = PRISE.set(p); }
    let (globaux, file) = registry_queue_init::<Fond>(&conn)?;
    let qh = file.handle();
    let mut ev: EventLoop<Fond> = EventLoop::try_new()?;
    WaylandSource::new(conn.clone(), file).insert(ev.handle()).map_err(|e| e.to_string())?;
    ev.handle().insert_source(ordres, |e, _, f: &mut Fond| if let Event::Msg(o) = e { f.ordre(o) }).map_err(|e| e.to_string())?;
    let mut d = wgpu::InstanceDescriptor::new_without_display_handle();
    d.backends = wgpu::Backends::VULKAN;
    let loin = Instant::now() - Duration::from_secs(60);
    let mut f = Fond {
        registre: RegistryState::new(&globaux),
        sorties: OutputState::new(&globaux, &qh),
        sieges: SeatState::new(&globaux, &qh),
        compositeur: CompositorState::bind(&globaux, &qh)?,
        coquille: XdgShell::bind(&globaux, &qh)?,
        vues: SimpleGlobal::bind(&globaux, &qh)?,
        formes: CursorShapeManager::bind(&globaux, &qh).ok(),
        pointeur: None,
        conn, qh: qh.clone(),
        instance: wgpu::Instance::new(d),
        carte: None,
        ecrans: vec![], scenes: vec![], attente: None, voulu: String::new(), ouvre: None,
        anime: true, pause: false,
        t: 20., horloge: loin, retard: 0., souris: (0., 0.), cible: (0., 0.), bouge: loin,
        bilan: std::env::var_os("BUREAU_BILAN").map(|_| Bilan { depuis: Instant::now(), temps: PresentationTimeState::bind(&globaux, &qh), envoyees: VecDeque::new(), vu: None, montrees: 0, jetees: 0, trous: 0, pire: 0., ecarts: vec![], calcul: 0. }),
    };
    loop {
        let delai = f.cadence();
        ev.dispatch(delai, &mut f)?;
    }
}

/// Courbe d'accélération de la maquette : cubic-bezier(.45, .05, .2, 1).
fn courbe(x: f64) -> f64 {
    let b = |a: f64, c: f64, s: f64| 3. * (1. - s) * (1. - s) * s * a + 3. * (1. - s) * s * s * c + s * s * s;
    let (mut lo, mut hi) = (0., 1.);
    for _ in 0..24 { let m = (lo + hi) / 2.; if b(0.45, 0.2, m) < x { lo = m } else { hi = m } }
    b(0.05, 1., lo)
}

impl Fond {
    fn ordre(&mut self, o: Ordre) {
        match o {
            Ordre::Choisit { id, x, y } => {
                if id == self.voulu { return; }
                self.voulu = id.clone();
                self.charge(id, x, y);
            }
            Ordre::Prete { ref id, .. } if *id != self.voulu => {} // l'utilisateur a déjà changé d'avis
            Ordre::Prete { id, scene: None, .. } => eprintln!("fond : « {id} » illisible"),
            Ordre::Prete { scene: Some(a), x, y, .. } => {
                if self.scenes.len() > 1 { self.scenes.remove(0); }
                self.scenes.push(*a);
                self.ouvre = (self.scenes.len() > 1).then_some((0., x, y));
                self.salit();
            }
            Ordre::Anime(a) => { self.anime = a; self.horloge = Instant::now(); }
            Ordre::Pause(p) => { self.pause = p; self.horloge = Instant::now(); self.salit(); }
        }
    }
    /// Images, textures et programmes se préparent dans un autre fil : l'ancien fond reste fluide pendant ce temps.
    fn charge(&mut self, id: String, x: f64, y: f64) {
        // la carte graphique n'est prête qu'avec le premier écran
        let Some(c) = self.carte.clone() else { self.attente = Some((id, x, y)); return };
        std::thread::spawn(move || { let scene = Scene::charge(&id).map(|s| Box::new(c.active(s))); super::ordre(Ordre::Prete { id, scene, x, y }) });
    }
    fn salit(&mut self) { for e in &mut self.ecrans { e.sale = true; } }

    /// Dessine ce qui doit l'être et dit quand revenir.
    fn cadence(&mut self) -> Option<Duration> {
        if self.carte.is_some() && let Some((id, x, y)) = self.attente.take() { self.charge(id, x, y); }
        if let Some(b) = &mut self.bilan { b.dit(); }
        if self.carte.is_none() || self.scenes.is_empty() || (self.pause && self.ouvre.is_none()) { return None; }
        let vivant = (self.anime && !self.pause) || self.ouvre.is_some();
        // pleine vitesse quand la souris bouge ou qu'un fond s'ouvre
        let libre = self.ouvre.is_some() || (CADENCE.is_none() && self.bouge.elapsed().as_secs_f64() < 0.7);
        let mut suite: Option<Duration> = None;
        for i in 0..self.ecrans.len() {
            let e = &self.ecrans[i];
            if !e.pret || e.cache || e.regle.0 == 0 || !(vivant || e.sale) { continue; }
            // un nombre entier de passages de l'écran entre deux images, avec un demi-passage de marge : jamais d'à-coup
            let pas = if libre { 0. } else { ((CADENCE.map_or(CALME, |n| 1. / n) / e.passage).round() - 0.5) * e.passage };
            let reste = pas - e.dernier.elapsed().as_secs_f64();
            if reste > 0. && !e.sale { let r = Duration::from_secs_f64(reste); suite = Some(suite.map_or(r, |s| s.min(r))); continue; }
            self.avance(e.passage);
            self.dessine(i);
        }
        if self.ouvre.is_some_and(|o| o.0 > OUVERTURE || self.ecrans.iter().all(|e| e.cache)) {
            self.ouvre = None;
            let n = self.scenes.len() - 1;
            self.scenes.drain(..n); // l'ancien fond rend sa mémoire
            self.salit();
        }
        suite
    }

    /// Le mouvement avance d'un nombre entier de passages de l'écran, comme les images qui le montrent : l'heure exacte du calcul, elle, varie toujours un peu et ferait trembler le décor.
    fn avance(&mut self, passage: f64) {
        let mut d = self.horloge.elapsed().as_secs_f64().min(0.1);
        self.horloge = Instant::now();
        if self.ecrans.iter().filter(|e| !e.cache).count() == 1 {
            self.retard += d;
            let n = (self.retard / passage).round().max(1.) * passage;
            d = n + (self.retard - n) * 0.03; // l'écart restant se rattrape sans se voir
            self.retard -= d;
        }
        if let Some(o) = &mut self.ouvre { o.0 += d; }
        if !self.anime { return; }
        self.t += d;
        // sans souris, le décor dérive doucement tout seul
        let k = ((self.bouge.elapsed().as_secs_f64() - 2.5) / 3.).clamp(0., 1.);
        let s = 1. - (-d * 4.2).exp();
        self.souris.0 += (self.cible.0 * (1. - k) + (self.t * 0.21).sin() * 0.55 * k - self.souris.0) * s;
        self.souris.1 += (self.cible.1 * (1. - k) + (self.t * 0.16 + 1.).sin() * 0.45 * k - self.souris.1) * s;
    }

    fn dessine(&mut self, i: usize) {
        use wgpu::CurrentSurfaceTexture::*;
        let debut = Instant::now();
        let (e, c) = (&mut self.ecrans[i], self.carte.as_ref().unwrap());
        let img = match e.gpu.get_current_texture() {
            Success(t) | Suboptimal(t) => t,
            Timeout | Occluded => { e.dernier = Instant::now(); return; }
            Outdated | Lost | Validation => { e.regle = (0, 0); regle(c, e); return; }
        };
        let (w, h) = e.regle;
        let ouverture = self.ouvre.map(|(d, x, y)| {
            let k = courbe((d / OUVERTURE).min(1.));
            [(x * w as f64) as f32, (y * h as f64) as f32, (k * 1.2 * (w as f64).hypot(h as f64)) as f32]
        });
        c.dessine(&img.texture.create_view(&Default::default()), (w, h), &mut self.scenes, self.t, self.souris, ouverture);
        let s = e.fenetre.wl_surface();
        s.frame(&self.qh, s.clone());
        if let Some(b) = &mut self.bilan && b.temps.feedback(s, &self.qh).is_ok() { b.envoyees.push_back(self.t); b.calcul += debut.elapsed().as_secs_f64(); }
        c.presente(img);
        (e.pret, e.sale, e.dernier) = (false, false, Instant::now());
    }

    fn ecran(&mut self, sortie: wl_output::WlOutput) {
        let Some(i) = self.sorties.info(&sortie) else { return };
        let Ok(vues) = self.vues.get() else { return };
        let (taille, pixels) = mesure(&i);
        let passage = passage(&i);
        let s = self.compositeur.create_surface(&self.qh);
        let vue = vues.get_viewport(&s, &self.qh, ());
        let fenetre = self.coquille.create_window(s, WindowDecorations::None, &self.qh);
        fenetre.set_app_id("bureau-fond");
        // l'extension lit ici l'écran auquel la fenêtre est destinée
        fenetre.set_title(format!("fond:{}", i.name.as_deref().unwrap_or("")));
        fenetre.set_min_size(Some(taille)); fenetre.set_max_size(Some(taille));
        fenetre.commit();
        let cible = wgpu::SurfaceTargetUnsafe::RawHandle {
            raw_display_handle: NonNull::new(self.conn.backend().display_ptr() as *mut _).map(|p| RawDisplayHandle::Wayland(WaylandDisplayHandle::new(p))),
            raw_window_handle: RawWindowHandle::Wayland(WaylandWindowHandle::new(NonNull::new(fenetre.wl_surface().id().as_ptr() as *mut _).expect("surface Wayland"))),
        };
        // SAFETY : la connexion vit autant que le programme, et `Ecran` détruit `gpu` avant `fenetre`.
        let gpu = match unsafe { self.instance.create_surface_unsafe(cible) } { Ok(g) => g, Err(e) => return eprintln!("fond : {e}") };
        if self.carte.is_none() {
            match Carte::nouvelle(self.instance.clone(), &gpu) { Ok(c) => self.carte = Some(Arc::new(c)), Err(e) => return eprintln!("fond : carte graphique indisponible, {e}") }
        }
        self.ecrans.push(Ecran { gpu, fenetre, vue, sortie, taille, pixels, regle: (0, 0), passage, cache: false, pret: true, sale: true, dernier: Instant::now() });
    }
}

/// Taille logique et taille réelle d'un écran : l'image est calculée au pixel près, même avec une échelle de 125 %.
fn mesure(i: &OutputInfo) -> ((u32, u32), (u32, u32)) {
    let u = |(a, b): (i32, i32)| (a.max(1) as u32, b.max(1) as u32);
    let p = u(i.modes.iter().find(|m| m.current).map_or((1920, 1080), |m| m.dimensions));
    let l = i.logical_size.map_or((p.0 / i.scale_factor.max(1) as u32, p.1 / i.scale_factor.max(1) as u32), u);
    // écran tourné : le mode reste en largeur, la taille logique non
    (l, if (p.0 > p.1) == (l.0 > l.1) { p } else { (p.1, p.0) })
}

fn passage(i: &OutputInfo) -> f64 { i.modes.iter().find(|m| m.current).filter(|m| m.refresh_rate > 10_000).map_or(1. / 60., |m| 1000. / m.refresh_rate as f64) }

fn regle(c: &Carte, e: &mut Ecran) {
    if e.pixels == e.regle { return; }
    let modes = e.gpu.get_capabilities(&c.adapter).present_modes;
    e.vue.set_destination(e.taille.0 as i32, e.taille.1 as i32);
    e.gpu.configure(&c.device, &wgpu::SurfaceConfiguration {
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        format: c.format,
        color_space: Default::default(),
        width: e.pixels.0, height: e.pixels.1,
        present_mode: if modes.contains(&wgpu::PresentMode::Mailbox) { wgpu::PresentMode::Mailbox } else { wgpu::PresentMode::Fifo },
        desired_maximum_frame_latency: 2,
        alpha_mode: wgpu::CompositeAlphaMode::Auto,
        view_formats: vec![],
    });
    (e.regle, e.pret, e.sale) = (e.pixels, true, true);
}

impl WindowHandler for Fond {
    fn request_close(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &Window) {}
    fn configure(&mut self, _: &Connection, _: &QueueHandle<Self>, f: &Window, c: WindowConfigure, _: u32) {
        let (Some(e), Some(k)) = (self.ecrans.iter_mut().find(|e| &e.fenetre == f), &self.carte) else { return };
        // rien n'est transparent : GNOME n'a pas à dessiner ce qui est dessous
        if let Ok(r) = Region::new(&self.compositeur) { r.add(0, 0, e.taille.0 as i32, e.taille.1 as i32); f.wl_surface().set_opaque_region(Some(r.wl_region())); }
        let cache = c.state.contains(WindowState::SUSPENDED);
        if e.cache != cache { e.cache = cache; e.pret = true; e.sale = true; self.horloge = Instant::now(); }
        regle(k, e);
    }
}
impl CompositorHandler for Fond {
    fn scale_factor_changed(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &wl_surface::WlSurface, _: i32) {}
    fn transform_changed(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &wl_surface::WlSurface, _: wl_output::Transform) {}
    fn frame(&mut self, _: &Connection, _: &QueueHandle<Self>, s: &wl_surface::WlSurface, _: u32) {
        if let Some(e) = self.ecrans.iter_mut().find(|e| e.fenetre.wl_surface() == s) { e.pret = true; }
    }
    fn surface_enter(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &wl_surface::WlSurface, _: &wl_output::WlOutput) {}
    fn surface_leave(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &wl_surface::WlSurface, _: &wl_output::WlOutput) {}
}
impl OutputHandler for Fond {
    fn output_state(&mut self) -> &mut OutputState { &mut self.sorties }
    fn new_output(&mut self, _: &Connection, _: &QueueHandle<Self>, o: wl_output::WlOutput) { self.ecran(o); }
    fn update_output(&mut self, _: &Connection, _: &QueueHandle<Self>, o: wl_output::WlOutput) {
        let Some((n, p)) = self.sorties.info(&o).map(|i| (mesure(&i), passage(&i))) else { return };
        if let Some(e) = self.ecrans.iter_mut().find(|e| e.sortie == o) { e.passage = p; }
        if let (Some(e), Some(k)) = (self.ecrans.iter_mut().find(|e| e.sortie == o), &self.carte) && (e.taille, e.pixels) != n {
            (e.taille, e.pixels) = n; e.regle = (0, 0);
            e.fenetre.set_min_size(Some(n.0)); e.fenetre.set_max_size(Some(n.0));
            regle(k, e);
        }
    }
    fn output_destroyed(&mut self, _: &Connection, _: &QueueHandle<Self>, o: wl_output::WlOutput) { self.ecrans.retain(|e| e.sortie != o); }
}
impl SeatHandler for Fond {
    fn seat_state(&mut self) -> &mut SeatState { &mut self.sieges }
    fn new_seat(&mut self, _: &Connection, _: &QueueHandle<Self>, _: wl_seat::WlSeat) {}
    fn new_capability(&mut self, _: &Connection, qh: &QueueHandle<Self>, s: wl_seat::WlSeat, c: Capability) {
        if c == Capability::Pointer && self.pointeur.is_none() && let Ok(p) = self.sieges.get_pointer(qh, &s) {
            let f = self.formes.as_ref().map(|m| m.get_shape_device(&p, qh));
            self.pointeur = Some((p, f));
        }
    }
    fn remove_capability(&mut self, _: &Connection, _: &QueueHandle<Self>, _: wl_seat::WlSeat, c: Capability) {
        if c == Capability::Pointer && let Some((p, f)) = self.pointeur.take() { if let Some(f) = f { f.destroy(); } p.release(); }
    }
    fn remove_seat(&mut self, _: &Connection, _: &QueueHandle<Self>, _: wl_seat::WlSeat) {}
}
impl PointerHandler for Fond {
    fn pointer_frame(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &wl_pointer::WlPointer, evs: &[PointerEvent]) {
        for v in evs {
            if let PointerEventKind::Enter { serial } = v.kind && let Some((_, Some(f))) = &self.pointeur { f.set_shape(serial, Shape::Default); }
            if matches!(v.kind, PointerEventKind::Enter { .. } | PointerEventKind::Motion { .. }) && let Some(e) = self.ecrans.iter().find(|e| e.fenetre.wl_surface() == &v.surface) {
                let k = |p: f64, t: u32| (p / t.max(1) as f64 * 2. - 1.).clamp(-1., 1.);
                self.cible = (k(v.position.0, e.taille.0), k(v.position.1, e.taille.1));
                self.bouge = Instant::now();
            }
            if let PointerEventKind::Press { button, .. } = v.kind { crate::dis(serde_json::json!({"clic": match button { 0x111 => 3, 0x112 => 2, _ => 1 }})) }
        }
    }
}
impl ProvidesRegistryState for Fond {
    fn registry(&mut self) -> &mut RegistryState { &mut self.registre }
    registry_handlers![OutputState, SeatState];
}
impl PresentationTimeHandler for Fond {
    fn presentation_time_state(&mut self) -> &mut PresentationTimeState { &mut self.bilan.as_mut().expect("demandé par le bilan seul").temps }
    fn presented(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &WpPresentationFeedback, _: &wl_surface::WlSurface, _: Vec<wl_output::WlOutput>, t: PresentTime, _: u32, _: u64, _: WEnum<Kind>) {
        if let Some(b) = &mut self.bilan { b.montre(t.tv_sec as f64 + t.tv_nsec as f64 * 1e-9); }
    }
    fn discarded(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &WpPresentationFeedback, _: &wl_surface::WlSurface) {
        if let Some(b) = &mut self.bilan { b.envoyees.pop_front(); b.jetees += 1; }
    }
}
delegate_presentation_time!(Fond);
delegate_compositor!(Fond);
delegate_output!(Fond);
delegate_seat!(Fond);
delegate_pointer!(Fond);
delegate_xdg_shell!(Fond);
delegate_xdg_window!(Fond);
delegate_simple!(Fond, WpViewporter, 1);
delegate_registry!(Fond);
impl AsMut<SimpleGlobal<WpViewporter, 1>> for Fond { fn as_mut(&mut self) -> &mut SimpleGlobal<WpViewporter, 1> { &mut self.vues } }
impl Dispatch<WpViewport, ()> for Fond { fn event(_: &mut Self, _: &WpViewport, _: wp_viewport::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {} }
impl Drop for Ecran { fn drop(&mut self) { self.vue.destroy() } }
