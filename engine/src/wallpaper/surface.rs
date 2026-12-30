//! Wallpaper windows, one per screen, and frame pacing. The extension puts them behind all the others.
use super::{Order, render::{Loaded, Renderer}, scene::Scene};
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

/// Maximum frames per second, when the display's own GPU has to draw (AESTHETIC_FPS).
static MAX_FPS: std::sync::LazyLock<Option<f64>> = std::sync::LazyLock::new(|| std::env::var("AESTHETIC_FPS").ok()?.parse().ok().filter(|n| *n > 0.));
/// At rest, the screen needs no more frames than this: a 165 Hz screen shows one in three.
const CALM: f64 = 1. / 60.;
const REVEAL: f64 = 0.9;

/// The Wayland socket, to hang up at once when stopping.
static SOCKET: std::sync::OnceLock<std::os::fd::OwnedFd> = std::sync::OnceLock::new();
/// The wallpaper windows disappear at once, without waiting for the graphics driver to free its memory.
pub fn close() { if let Some(p) = SOCKET.get() { let _ = rustix::net::shutdown(p, rustix::net::Shutdown::Both); } }

struct Screen {
    // the graphics surface must go away before the Wayland surface
    gpu: wgpu::Surface<'static>,
    window: Window,
    viewport: WpViewport,
    output: wl_output::WlOutput,
    /// size on screen, in logical units, and real size of the image, in pixels
    size: (u32, u32),
    pixels: (u32, u32),
    configured: (u32, u32),
    /// time between two screen refreshes, in seconds
    refresh: f64,
    /// GNOME tells when nothing of the window is visible any more
    hidden: bool,
    ready: bool,
    dirty: bool,
    last: Instant,
}

/// Frame pacing report (AESTHETIC_REPORT): what the screen really showed, and how far the motion strays from real time between frames.
struct Report { since: Instant, timing: PresentationTimeState, sent: VecDeque<f64>, seen: Option<(f64, f64)>, shown: u32, dropped: u32, gaps: u32, worst: f64, errors: Vec<f64>, cost: f64 }
impl Report {
    fn record(&mut self, when: f64) {
        let Some(t) = self.sent.pop_front() else { return };
        self.shown += 1;
        if let Some((q, a)) = self.seen.replace((when, t)) {
            let d = when - q;
            if d > 0.025 { self.gaps += 1; }
            self.worst = self.worst.max(d);
            self.errors.push(((t - a) - d).abs() * 1000.);
        }
    }
    fn print(&mut self) {
        let s = self.since.elapsed().as_secs_f64();
        if s < 2. { return; }
        self.errors.sort_by(f64::total_cmp);
        let q = |x: f64| self.errors.get((x * self.errors.len() as f64) as usize).copied().unwrap_or(0.);
        eprintln!("wallpaper: {:.1} frames/s shown, {} dropped, {} gaps (worst {:.1} ms), jitter median {:.2} p95 {:.2} max {:.2} ms, computing {:.2} ms", self.shown as f64 / s, self.dropped, self.gaps, self.worst * 1000., q(0.5), q(0.95), self.errors.last().copied().unwrap_or(0.), self.cost * 1000. / self.shown.max(1) as f64);
        (self.since, self.shown, self.dropped, self.gaps, self.worst, self.cost) = (Instant::now(), 0, 0, 0, 0., 0.);
        self.errors.clear();
    }
}

struct Wallpaper {
    registry: RegistryState,
    outputs: OutputState,
    seats: SeatState,
    compositor: CompositorState,
    shell: XdgShell,
    viewports: SimpleGlobal<WpViewporter, 1>,
    cursors: Option<CursorShapeManager>,
    pointer: Option<(wl_pointer::WlPointer, Option<WpCursorShapeDeviceV1>)>,
    conn: Connection,
    qh: QueueHandle<Wallpaper>,
    instance: wgpu::Instance,
    renderer: Option<Arc<Renderer>>,
    screens: Vec<Screen>,
    scenes: Vec<Loaded>,
    waiting: Option<(String, f64, f64)>,
    wanted: String,
    /// elapsed time and center of the circle through which a new wallpaper appears
    opening: Option<(f64, f64, f64)>,
    animated: bool,
    paused: bool,
    t: f64,
    clock: Instant,
    /// real time that the motion still has to catch up
    lag: f64,
    mouse: (f64, f64),
    target: (f64, f64),
    moved_at: Instant,
    report: Option<Report>,
}

pub fn run(orders: Channel<Order>) -> Result<(), Box<dyn std::error::Error>> {
    let conn = Connection::connect_to_env()?;
    if let Ok(p) = conn.backend().poll_fd().try_clone_to_owned() { let _ = SOCKET.set(p); }
    let (globals, queue) = registry_queue_init::<Wallpaper>(&conn)?;
    let qh = queue.handle();
    let mut ev: EventLoop<Wallpaper> = EventLoop::try_new()?;
    WaylandSource::new(conn.clone(), queue).insert(ev.handle()).map_err(|e| e.to_string())?;
    ev.handle().insert_source(orders, |e, _, f: &mut Wallpaper| if let Event::Msg(o) = e { f.order(o) }).map_err(|e| e.to_string())?;
    let mut d = wgpu::InstanceDescriptor::new_without_display_handle();
    d.backends = wgpu::Backends::VULKAN;
    let long_ago = Instant::now() - Duration::from_secs(60);
    let mut f = Wallpaper {
        registry: RegistryState::new(&globals),
        outputs: OutputState::new(&globals, &qh),
        seats: SeatState::new(&globals, &qh),
        compositor: CompositorState::bind(&globals, &qh)?,
        shell: XdgShell::bind(&globals, &qh)?,
        viewports: SimpleGlobal::bind(&globals, &qh)?,
        cursors: CursorShapeManager::bind(&globals, &qh).ok(),
        pointer: None,
        conn, qh: qh.clone(),
        instance: wgpu::Instance::new(d),
        renderer: None,
        screens: vec![], scenes: vec![], waiting: None, wanted: String::new(), opening: None,
        animated: true, paused: false,
        t: 20., clock: long_ago, lag: 0., mouse: (0., 0.), target: (0., 0.), moved_at: long_ago,
        report: std::env::var_os("AESTHETIC_REPORT").map(|_| Report { since: Instant::now(), timing: PresentationTimeState::bind(&globals, &qh), sent: VecDeque::new(), seen: None, shown: 0, dropped: 0, gaps: 0, worst: 0., errors: vec![], cost: 0. }),
    };
    loop {
        let delay = f.pace();
        ev.dispatch(delay, &mut f)?;
    }
}

/// Easing curve of the original design: cubic-bezier(.45, .05, .2, 1).
fn curve(x: f64) -> f64 {
    let b = |a: f64, c: f64, s: f64| 3. * (1. - s) * (1. - s) * s * a + 3. * (1. - s) * s * s * c + s * s * s;
    let (mut lo, mut hi) = (0., 1.);
    for _ in 0..24 { let m = (lo + hi) / 2.; if b(0.45, 0.2, m) < x { lo = m } else { hi = m } }
    b(0.05, 1., lo)
}

impl Wallpaper {
    fn order(&mut self, o: Order) {
        match o {
            Order::Pick { id, x, y } => {
                if id == self.wanted { return; }
                self.wanted = id.clone();
                self.load(id, x, y);
            }
            Order::Ready { ref id, .. } if *id != self.wanted => {} // the user has already changed their mind
            Order::Ready { id, scene: None, .. } => eprintln!("wallpaper: cannot read {id}"),
            Order::Ready { scene: Some(a), x, y, .. } => {
                if self.scenes.len() > 1 { self.scenes.remove(0); }
                self.scenes.push(*a);
                self.opening = (self.scenes.len() > 1).then_some((0., x, y));
                self.mark_dirty();
            }
            Order::Animate(a) => { self.animated = a; self.clock = Instant::now(); }
            Order::Pause(p) => { self.paused = p; self.clock = Instant::now(); self.mark_dirty(); }
        }
    }
    /// Images, textures and programs are prepared in another thread: the old wallpaper stays smooth meanwhile.
    fn load(&mut self, id: String, x: f64, y: f64) {
        // the graphics card is only ready with the first screen
        let Some(c) = self.renderer.clone() else { self.waiting = Some((id, x, y)); return };
        std::thread::spawn(move || { let scene = Scene::load(&id).map(|s| Box::new(c.load(s))); super::order(Order::Ready { id, scene, x, y }) });
    }
    fn mark_dirty(&mut self) { for e in &mut self.screens { e.dirty = true; } }

    /// Draws what has to be drawn and tells when to come back.
    fn pace(&mut self) -> Option<Duration> {
        if self.renderer.is_some() && let Some((id, x, y)) = self.waiting.take() { self.load(id, x, y); }
        if let Some(b) = &mut self.report { b.print(); }
        if self.renderer.is_none() || self.scenes.is_empty() || (self.paused && self.opening.is_none()) { return None; }
        let alive = (self.animated && !self.paused) || self.opening.is_some();
        // full speed when the mouse moves or a wallpaper opens
        let unlimited = self.opening.is_some() || (MAX_FPS.is_none() && self.moved_at.elapsed().as_secs_f64() < 0.7);
        let mut next: Option<Duration> = None;
        for i in 0..self.screens.len() {
            let e = &self.screens[i];
            if !e.ready || e.hidden || e.configured.0 == 0 || !(alive || e.dirty) { continue; }
            // a whole number of screen refreshes between two frames, with half a refresh of margin: never a jolt
            let step = if unlimited { 0. } else { ((MAX_FPS.map_or(CALM, |n| 1. / n) / e.refresh).round() - 0.5) * e.refresh };
            let left = step - e.last.elapsed().as_secs_f64();
            if left > 0. && !e.dirty { let r = Duration::from_secs_f64(left); next = Some(next.map_or(r, |s| s.min(r))); continue; }
            self.advance(e.refresh);
            self.draw(i);
        }
        if self.opening.is_some_and(|o| o.0 > REVEAL || self.screens.iter().all(|e| e.hidden)) {
            self.opening = None;
            let n = self.scenes.len() - 1;
            self.scenes.drain(..n); // the old wallpaper frees its memory
            self.mark_dirty();
        }
        next
    }

    /// Motion advances by a whole number of screen refreshes, like the frames that show it: the exact time of the computation always varies a little and would make the scenery shake.
    fn advance(&mut self, refresh: f64) {
        let mut d = self.clock.elapsed().as_secs_f64().min(0.1);
        self.clock = Instant::now();
        if self.screens.iter().filter(|e| !e.hidden).count() == 1 {
            self.lag += d;
            let n = (self.lag / refresh).round().max(1.) * refresh;
            d = n + (self.lag - n) * 0.03; // the remaining gap is caught up without being noticed
            self.lag -= d;
        }
        if let Some(o) = &mut self.opening { o.0 += d; }
        if !self.animated { return; }
        self.t += d;
        // without a mouse, the scenery slowly drifts by itself
        let k = ((self.moved_at.elapsed().as_secs_f64() - 2.5) / 3.).clamp(0., 1.);
        let s = 1. - (-d * 4.2).exp();
        self.mouse.0 += (self.target.0 * (1. - k) + (self.t * 0.21).sin() * 0.55 * k - self.mouse.0) * s;
        self.mouse.1 += (self.target.1 * (1. - k) + (self.t * 0.16 + 1.).sin() * 0.45 * k - self.mouse.1) * s;
    }

    fn draw(&mut self, i: usize) {
        use wgpu::CurrentSurfaceTexture::*;
        let start = Instant::now();
        let (e, c) = (&mut self.screens[i], self.renderer.as_ref().unwrap());
        let img = match e.gpu.get_current_texture() {
            Success(t) | Suboptimal(t) => t,
            Timeout | Occluded => { e.last = Instant::now(); return; }
            Outdated | Lost | Validation => { e.configured = (0, 0); configure(c, e); return; }
        };
        let (w, h) = e.configured;
        let reveal = self.opening.map(|(d, x, y)| {
            let k = curve((d / REVEAL).min(1.));
            [(x * w as f64) as f32, (y * h as f64) as f32, (k * 1.2 * (w as f64).hypot(h as f64)) as f32]
        });
        c.draw(&img.texture.create_view(&Default::default()), (w, h), &mut self.scenes, self.t, self.mouse, reveal);
        let s = e.window.wl_surface();
        s.frame(&self.qh, s.clone());
        if let Some(b) = &mut self.report && b.timing.feedback(s, &self.qh).is_ok() { b.sent.push_back(self.t); b.cost += start.elapsed().as_secs_f64(); }
        c.present(img);
        (e.ready, e.dirty, e.last) = (false, false, Instant::now());
    }

    fn add_screen(&mut self, output: wl_output::WlOutput) {
        let Some(i) = self.outputs.info(&output) else { return };
        let Ok(viewports) = self.viewports.get() else { return };
        let (size, pixels) = measure(&i);
        let refresh = refresh(&i);
        let s = self.compositor.create_surface(&self.qh);
        let viewport = viewports.get_viewport(&s, &self.qh, ());
        let window = self.shell.create_window(s, WindowDecorations::None, &self.qh);
        window.set_app_id("aesthetic-wallpaper");
        // this is where the extension reads which screen the window is meant for
        window.set_title(format!("wallpaper:{}", i.name.as_deref().unwrap_or("")));
        window.set_min_size(Some(size)); window.set_max_size(Some(size));
        window.commit();
        let target = wgpu::SurfaceTargetUnsafe::RawHandle {
            raw_display_handle: NonNull::new(self.conn.backend().display_ptr() as *mut _).map(|p| RawDisplayHandle::Wayland(WaylandDisplayHandle::new(p))),
            raw_window_handle: RawWindowHandle::Wayland(WaylandWindowHandle::new(NonNull::new(window.wl_surface().id().as_ptr() as *mut _).expect("Wayland surface"))),
        };
        // SAFETY: the connection lives as long as the program, and `Screen` destroys `gpu` before `window`.
        let gpu = match unsafe { self.instance.create_surface_unsafe(target) } { Ok(g) => g, Err(e) => return eprintln!("wallpaper: {e}") };
        if self.renderer.is_none() {
            match Renderer::new(self.instance.clone(), &gpu) { Ok(c) => self.renderer = Some(Arc::new(c)), Err(e) => return eprintln!("wallpaper: graphics card not available, {e}") }
        }
        self.screens.push(Screen { gpu, window, viewport, output, size, pixels, configured: (0, 0), refresh, hidden: false, ready: true, dirty: true, last: Instant::now() });
    }
}

/// Logical size and real size of a screen: the image is computed to the exact pixel, even at 125 % scaling.
fn measure(i: &OutputInfo) -> ((u32, u32), (u32, u32)) {
    let u = |(a, b): (i32, i32)| (a.max(1) as u32, b.max(1) as u32);
    let p = u(i.modes.iter().find(|m| m.current).map_or((1920, 1080), |m| m.dimensions));
    let l = i.logical_size.map_or((p.0 / i.scale_factor.max(1) as u32, p.1 / i.scale_factor.max(1) as u32), u);
    // rotated screen: the mode stays in landscape, the logical size does not
    (l, if (p.0 > p.1) == (l.0 > l.1) { p } else { (p.1, p.0) })
}

fn refresh(i: &OutputInfo) -> f64 { i.modes.iter().find(|m| m.current).filter(|m| m.refresh_rate > 10_000).map_or(1. / 60., |m| 1000. / m.refresh_rate as f64) }

fn configure(c: &Renderer, e: &mut Screen) {
    if e.pixels == e.configured { return; }
    let modes = e.gpu.get_capabilities(&c.adapter).present_modes;
    e.viewport.set_destination(e.size.0 as i32, e.size.1 as i32);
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
    (e.configured, e.ready, e.dirty) = (e.pixels, true, true);
}

impl WindowHandler for Wallpaper {
    fn request_close(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &Window) {}
    fn configure(&mut self, _: &Connection, _: &QueueHandle<Self>, f: &Window, c: WindowConfigure, _: u32) {
        let (Some(e), Some(k)) = (self.screens.iter_mut().find(|e| &e.window == f), &self.renderer) else { return };
        // nothing is transparent: GNOME does not have to draw what lies below
        if let Ok(r) = Region::new(&self.compositor) { r.add(0, 0, e.size.0 as i32, e.size.1 as i32); f.wl_surface().set_opaque_region(Some(r.wl_region())); }
        let hidden = c.state.contains(WindowState::SUSPENDED);
        if e.hidden != hidden { e.hidden = hidden; e.ready = true; e.dirty = true; self.clock = Instant::now(); }
        configure(k, e);
    }
}
impl CompositorHandler for Wallpaper {
    fn scale_factor_changed(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &wl_surface::WlSurface, _: i32) {}
    fn transform_changed(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &wl_surface::WlSurface, _: wl_output::Transform) {}
    fn frame(&mut self, _: &Connection, _: &QueueHandle<Self>, s: &wl_surface::WlSurface, _: u32) {
        if let Some(e) = self.screens.iter_mut().find(|e| e.window.wl_surface() == s) { e.ready = true; }
    }
    fn surface_enter(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &wl_surface::WlSurface, _: &wl_output::WlOutput) {}
    fn surface_leave(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &wl_surface::WlSurface, _: &wl_output::WlOutput) {}
}
impl OutputHandler for Wallpaper {
    fn output_state(&mut self) -> &mut OutputState { &mut self.outputs }
    fn new_output(&mut self, _: &Connection, _: &QueueHandle<Self>, o: wl_output::WlOutput) { self.add_screen(o); }
    fn update_output(&mut self, _: &Connection, _: &QueueHandle<Self>, o: wl_output::WlOutput) {
        let Some((n, p)) = self.outputs.info(&o).map(|i| (measure(&i), refresh(&i))) else { return };
        if let Some(e) = self.screens.iter_mut().find(|e| e.output == o) { e.refresh = p; }
        if let (Some(e), Some(k)) = (self.screens.iter_mut().find(|e| e.output == o), &self.renderer) && (e.size, e.pixels) != n {
            (e.size, e.pixels) = n; e.configured = (0, 0);
            e.window.set_min_size(Some(n.0)); e.window.set_max_size(Some(n.0));
            configure(k, e);
        }
    }
    fn output_destroyed(&mut self, _: &Connection, _: &QueueHandle<Self>, o: wl_output::WlOutput) { self.screens.retain(|e| e.output != o); }
}
impl SeatHandler for Wallpaper {
    fn seat_state(&mut self) -> &mut SeatState { &mut self.seats }
    fn new_seat(&mut self, _: &Connection, _: &QueueHandle<Self>, _: wl_seat::WlSeat) {}
    fn new_capability(&mut self, _: &Connection, qh: &QueueHandle<Self>, s: wl_seat::WlSeat, c: Capability) {
        if c == Capability::Pointer && self.pointer.is_none() && let Ok(p) = self.seats.get_pointer(qh, &s) {
            let f = self.cursors.as_ref().map(|m| m.get_shape_device(&p, qh));
            self.pointer = Some((p, f));
        }
    }
    fn remove_capability(&mut self, _: &Connection, _: &QueueHandle<Self>, _: wl_seat::WlSeat, c: Capability) {
        if c == Capability::Pointer && let Some((p, f)) = self.pointer.take() { if let Some(f) = f { f.destroy(); } p.release(); }
    }
    fn remove_seat(&mut self, _: &Connection, _: &QueueHandle<Self>, _: wl_seat::WlSeat) {}
}
impl PointerHandler for Wallpaper {
    fn pointer_frame(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &wl_pointer::WlPointer, evs: &[PointerEvent]) {
        for v in evs {
            if let PointerEventKind::Enter { serial } = v.kind && let Some((_, Some(f))) = &self.pointer { f.set_shape(serial, Shape::Default); }
            if matches!(v.kind, PointerEventKind::Enter { .. } | PointerEventKind::Motion { .. }) && let Some(e) = self.screens.iter().find(|e| e.window.wl_surface() == &v.surface) {
                let k = |p: f64, t: u32| (p / t.max(1) as f64 * 2. - 1.).clamp(-1., 1.);
                self.target = (k(v.position.0, e.size.0), k(v.position.1, e.size.1));
                self.moved_at = Instant::now();
            }
            if let PointerEventKind::Press { button, .. } = v.kind { crate::send(serde_json::json!({"click": match button { 0x111 => 3, 0x112 => 2, _ => 1 }})) }
        }
    }
}
impl ProvidesRegistryState for Wallpaper {
    fn registry(&mut self) -> &mut RegistryState { &mut self.registry }
    registry_handlers![OutputState, SeatState];
}
impl PresentationTimeHandler for Wallpaper {
    fn presentation_time_state(&mut self) -> &mut PresentationTimeState { &mut self.report.as_mut().expect("only requested by the report").timing }
    fn presented(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &WpPresentationFeedback, _: &wl_surface::WlSurface, _: Vec<wl_output::WlOutput>, t: PresentTime, _: u32, _: u64, _: WEnum<Kind>) {
        if let Some(b) = &mut self.report { b.record(t.tv_sec as f64 + t.tv_nsec as f64 * 1e-9); }
    }
    fn discarded(&mut self, _: &Connection, _: &QueueHandle<Self>, _: &WpPresentationFeedback, _: &wl_surface::WlSurface) {
        if let Some(b) = &mut self.report { b.sent.pop_front(); b.dropped += 1; }
    }
}
delegate_presentation_time!(Wallpaper);
delegate_compositor!(Wallpaper);
delegate_output!(Wallpaper);
delegate_seat!(Wallpaper);
delegate_pointer!(Wallpaper);
delegate_xdg_shell!(Wallpaper);
delegate_xdg_window!(Wallpaper);
delegate_simple!(Wallpaper, WpViewporter, 1);
delegate_registry!(Wallpaper);
impl AsMut<SimpleGlobal<WpViewporter, 1>> for Wallpaper { fn as_mut(&mut self) -> &mut SimpleGlobal<WpViewporter, 1> { &mut self.viewports } }
impl Dispatch<WpViewport, ()> for Wallpaper { fn event(_: &mut Self, _: &WpViewport, _: wp_viewport::Event, _: &(), _: &Connection, _: &QueueHandle<Self>) {} }
impl Drop for Screen { fn drop(&mut self) { self.viewport.destroy() } }
