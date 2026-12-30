//! Lit la description d'un fond (donnees/fonds.json) et la traduit en dessins prêts pour la carte graphique.
use serde_json::Value;
use std::{f64::consts::PI, path::Path};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Genre { Image, Grain, Nappe }

const FX: usize = 12;
/// Tailles des blocs uniformes, en flottants (std140). Les 4 premiers portent l'ouverture en cercle.
const T_PLAN: usize = 4 + 20;
const T_GRAIN: usize = 4 + 28;
const T_NAPPE: usize = 4 + 20;

/// Un dessin : plan d'image, nuage de particules ou nappe de brume.
pub struct Dessin {
    pub genre: Genre,
    pub image: usize,
    pub instances: u32,
    pub u: Vec<f32>,
    /// fin du programme de la carte graphique, écrite pour ce plan
    pub code: String,
    /// force de la parallaxe en haut et en bas du plan
    z: [f64; 2],
    bob: [f64; 5],
}

/// Une image et ses réductions successives, en alpha prémultiplié.
pub struct Image { pub niveaux: Vec<(u32, u32, Vec<u8>)> }

pub struct Scene { pub dessins: Vec<Dessin>, pub images: Vec<Image>, zoom: f32 }

/// La description d'un fond, relue à chaque fois : la liste peut changer en cours de route.
fn fiche(id: &str) -> Option<Value> {
    let f = crate::lieu(id).join("fonds.json");
    let mut c: Value = std::fs::read(&f).ok().and_then(|b| serde_json::from_slice(&b).ok()).or_else(|| { eprintln!("fond : {} illisible", f.display()); None })?;
    Some(c["fonds"][id].take())
}

fn n(v: &Value, i: usize) -> f64 { v[i].as_f64().unwrap_or(0.) }
fn ou(v: f64, d: f64) -> f64 { if v == 0. { d } else { v } }
fn champ(v: &Value, k: &str, d: f64) -> f64 { v[k].as_f64().unwrap_or(d) }
fn couleur(o: &mut [f32], hex: &str, a: f64) {
    for i in 0..3 { o[i] = u8::from_str_radix(hex.get(1 + 2 * i..3 + 2 * i).unwrap_or("ff"), 16).unwrap_or(255) as f32 / 255.; }
    o[3] = a as f32;
}
fn pose(o: &mut [f32], v: &[f64]) { for (o, v) in o.iter_mut().zip(v) { *o = *v as f32; } }

fn grain(k: &str) -> f64 { ["dust", "rain", "ember", "petal", "fil", "smoke", "line"].iter().position(|e| *e == k).unwrap_or(0) as f64 }

impl Scene {
    pub fn charge(id: &str) -> Option<Scene> {
        let o = &fiche(id)?;
        let boites = o["plans"].as_array()?;
        let mut dessins = Vec::new();
        particules(&o["P"], -1, &mut dessins);
        for (i, b) in boites.iter().enumerate() {
            dessins.push(plan(i, b, &o["L"][i]));
            particules(&o["P"], i as i64, &mut dessins);
        }
        let dossier = crate::lieu(id).join("fonds").join(id);
        // un fil par plan : décodage, prémultiplication et réductions
        let images: Option<Vec<Image>> = std::thread::scope(|s| {
            let fils: Vec<_> = (0..boites.len()).map(|i| { let f = dossier.join(format!("{i}.webp")); s.spawn(move || Image::lit(&f)) }).collect();
            fils.into_iter().map(|f| f.join().ok().flatten()).collect()
        });
        let images = images?;
        for d in dessins.iter_mut().filter(|d| d.genre == Genre::Image) {
            // niveau de réduction qui sert à mesurer le contraste local
            d.u[4 + 18] = (images[d.image].niveaux[0].0 as f32 / d.u[4 + 2] / 1920. * 22.).log2();
        }
        Some(Scene { dessins, images, zoom: champ(o, "zoom", 1.05) as f32 })
    }

    /// Complète les blocs uniformes pour l'instant `t`, la souris en (mx, my) et l'ouverture `rv`.
    pub fn anime(&mut self, t: f64, mx: f64, my: f64, rv: [f32; 4]) {
        for d in &mut self.dessins {
            let [bx, by, bv, bp, br] = d.bob;
            let (bx, by) = (bx * (t * bv + bp).sin() / 1920., by * (t * bv * br + bp).sin() / 1080.);
            let dec = |z: f64| [(-mx * z / 1920. + bx) as f32, (-my * z * 0.62 / 1080. + by) as f32];
            let (h, b) = (dec(d.z[0]), dec(d.z[1]));
            d.u[..4].copy_from_slice(&rv);
            let f = &mut d.u[4..];
            match d.genre {
                Genre::Image => { f[8..10].copy_from_slice(&h); f[10..12].copy_from_slice(&b); f[14] = self.zoom; f[15] = t as f32; }
                Genre::Grain => { f[12] = t as f32; f[15] = self.zoom; f[16..18].copy_from_slice(&h); }
                Genre::Nappe => { f[..2].copy_from_slice(&h); f[2] = self.zoom; f[3] = t as f32; }
            }
        }
    }
}

fn particules(liste: &Value, apres: i64, sortie: &mut Vec<Dessin>) {
    for p in liste.as_array().into_iter().flatten() {
        if p["at"].as_i64().unwrap_or(0) != apres { continue; }
        let k = p["k"].as_str().unwrap_or("");
        let (alpha, add) = (champ(p, "a", 1.), champ(p, "add", 1.));
        let c = p["c"].as_str().unwrap_or("#ffffff");
        let z = champ(p, "z", 0.);
        let mut d = Dessin { genre: Genre::Nappe, image: 0, instances: 1, u: vec![0.; T_NAPPE], code: String::new(), z: [z, z], bob: [0., 0., 0., 0., 1.] };
        if k == "brume" || k == "rays" {
            let f = &mut d.u[4..];
            pose(&mut f[4..], &[1., add, (k == "rays") as u8 as f64]);
            couleur(&mut f[8..], c, alpha);
            if k == "brume" {
                pose(&mut f[12..], &[n(&p["y"], 0) / 100., n(&p["y"], 1) / 100., champ(p, "s", 3.), champ(p, "f", 12.) / 100., champ(p, "v", 0.03)]);
            } else {
                pose(&mut f[12..], &[champ(p, "x", 0.) / 100., champ(p, "y", 0.) / 100., champ(p, "r0", 1.) / 100., champ(p, "r", 0.) / 100., champ(p, "s", 14.), champ(p, "v", 0.15)]);
            }
        } else {
            d.genre = Genre::Grain;
            d.instances = champ(p, "n", 0.) as u32;
            d.u = vec![0.; T_GRAIN];
            let f = &mut d.u[4..];
            let (v, s, q) = (&p["v"], &p["s"], if k == "fil" { 1. } else { 100. });
            pose(f, &if p["box"].is_array() { std::array::from_fn(|i| n(&p["box"], i) / 100.) } else { [0., 0., 1., 1.] });
            pose(&mut f[4..], &[n(v, 0) / 100., n(v, 1) / 100., n(v, 2) / q, ou(n(v, 3), 1.)]);
            pose(&mut f[8..], &[n(s, 0) / 1920., n(s, 1) / 1920., d.instances as f64, champ(p, "seed", (apres + 1) as f64 * 1.37)]);
            pose(&mut f[13..], &[16. / 9., grain(k)]);
            pose(&mut f[18..], &[add, 1.]);
            couleur(&mut f[20..], c, alpha);
            couleur(&mut f[24..], p["c2"].as_str().unwrap_or(c), alpha);
        }
        sortie.push(d);
    }
}

fn plan(i: usize, b: &Value, l: &Value) -> Dessin {
    let (x, y, w, h) = (n(b, 0), n(b, 1), n(b, 2), n(b, 3));
    let z = &l["z"];
    let z = if z.is_array() { [n(z, 0), n(z, 1)] } else { [z.as_f64().unwrap_or(0.); 2] };
    let mut bob: [f64; 5] = std::array::from_fn(|k| n(&l["bob"], k));
    bob[4] = ou(bob[4], 1.);
    let mut u = vec![0.; T_PLAN];
    let f = &mut u[4..];
    pose(f, &[x, y, w, h]);
    // le plan déborde de l'écran là où il en touche le bord, pour ne jamais se découvrir
    let quad = if i == 0 { [-0.02, -0.02, 1.04, 1.04] } else {
        const M: f64 = 0.006;
        let (x0, y0) = (if x < 0.004 { -0.03 } else { x - M }, if y < 0.004 { -0.03 } else { y - M });
        let (x1, y1) = (if x + w > 0.996 { 1.03 } else { x + w + M }, if y + h > 0.996 { 1.03 } else { y + h + M });
        [x0, y0, x1 - x0, y1 - y0]
    };
    pose(&mut f[4..], &quad);
    let yr = &l["y"];
    pose(&mut f[12..], &if yr.is_array() { [n(yr, 0) / 100., n(yr, 1) / 100.] } else { [0., 1.] });
    let fx = l["fx"].as_array().map_or(&[][..], |v| &v[..v.len().min(FX)]);
    pose(&mut f[16..], &[champ(l, "T", 24.), 1.]);
    let mut ecrit = Ecrit::default();
    for (j, e) in fx.iter().enumerate() {
        let (k, r) = (e[0].as_str().unwrap_or(""), &e[1]);
        let p = |i: usize| n(e, i + 2);
        let mut rg: [f64; 4] = std::array::from_fn(|c| n(r, c) / 100.);
        let (a, b): ([f64; 3], [f64; 4]) = match k {
            "sway" => ([p(0), p(1), 0.], [p(2) / 100., p(3) / 100., ou(p(4), 10.) / 100., 0.]),
            "rip" => ([p(0), p(1), ou(p(2), 20.)], [0.; 4]),
            "flow" => ([p(0) / 100., p(1) / 100., e[4].as_f64().unwrap_or(1.) / 100.], [0.; 4]),
            "rad" | "swirl" => ([p(0), 0., 0.], [p(1) / 100., p(2) / 100., 0., 0.]),
            "glow" => ([p(0), p(1), p(2)], [p(3), ou(p(4), j as f64 * 3.1), 0., 0.]),
            "win" | "tw" => ([p(0), p(1), p(2)], [p(3), 0., 0., 0.]),
            "sheen" => ([p(0), p(1), ou(p(2), 0.18)], [p(3), p(4) * PI / 180., ou(p(5), 4.5), 0.]),
            "rot" => {
                // le plan entier tourne : son cadre doit contenir le cercle
                let ra = rg[2];
                pose(&mut f[4..], &[rg[0] - ra, rg[1] - ra * 1.78, 2. * ra, 2. * ra * 1.78]);
                ([p(0), p(1), 0.], [p(2) * PI / 180., ou(p(3), 1.), 0., 0.])
            }
            "grid" => { rg[1] = n(r, 1); ([p(0), p(1), p(2)], [0.; 4]) }
            _ => ([p(0), p(1), p(2)], [0.; 4]),
        };
        ecrit.ajoute(k, &[0., a[0], a[1], a[2]], &rg, &b);
    }
    Dessin { genre: Genre::Image, image: i, instances: 1, u, code: ecrit.fin(), z, bob }
}

/// Écrit le `main()` d'un plan : ses effets, dans l'ordre, avec leurs valeurs en constantes.
#[derive(Default)]
struct Ecrit { bouge: String, lumiere: String, coupe: bool, coule: bool, autour: bool, lecture: Option<String> }
impl Ecrit {
    fn ajoute(&mut self, k: &str, a: &[f64; 4], r: &[f64; 4], b: &[f64; 4]) {
        let v = |x: &[f64; 4]| format!("vec4({:?},{:?},{:?},{:?})", x[0] as f32, x[1] as f32, x[2] as f32, x[3] as f32);
        let (a, r, b) = (v(a), v(r), v(b));
        match k {
            "rot" => { self.coupe = true; self.bouge += &format!("rot({a},{r},{b},p);") }
            "sway" | "rip" | "br" | "vib" | "herbe" | "mv" => self.bouge += &format!("{k}({a},{r},{b},d);"),
            "flow" | "rad" | "swirl" => { self.coule = true; self.bouge += &format!("{k}({a},{r},{b},V);") }
            "glow" => self.lumiere += &format!("glow({a},{r},{b},p,l,mul);"),
            "win" | "tw" => { self.autour = true; self.lumiere += &format!("{k}({a},{r},{b},p,l,lb,pt,mul);") }
            "sheen" => self.lumiere += &format!("sheen({a},{r},{b},p,q,l,add);"),
            "flash" => self.lumiere += &format!("flash({a},{r},{b},p,q,add);"),
            "grid" => self.lecture = Some(format!("GRID({a},{r},p)")),
            "ribs" => self.lecture = Some(format!("ribs({a},p)")),
            _ => {}
        }
    }
    fn fin(self) -> String {
        let s = if self.coupe { "SC" } else { "S" };
        let mut o = format!("void main(){{gx=dFdx(uv)/uBox.zw;gy=dFdy(uv)/uBox.zw;vec2 p=uv,d=vec2(0),V=vec2(0);{}p+=d;vec4 c;", self.bouge);
        o += &match self.lecture {
            Some(l) => format!("c={};", l.replace("GRID", if self.coupe { "gridC" } else { "grid" })),
            // l'image coule : deux copies décalées se relaient sans raccord visible
            None if self.coule => format!("if(dot(V,V)>1e-9){{float f1=fract(t/uT),f2=fract(t/uT+.5);c=mix({s}(p-V*(f1-.5)),{s}(p-V*(f2-.5)),smoothstep(0.,1.,abs(1.-2.*f1)));}}else c={s}(p);"),
            None => format!("c={s}(p);"),
        };
        if !self.lumiere.is_empty() {
            o += "vec3 q=c.rgb/max(c.a,1e-3),add=vec3(0);float l=lum(c),mul=1.;";
            if self.autour { o += "float lb=fond(p),pt=smoothstep(.05,.16,l-lb);" }
            o += &self.lumiere;
            o += "c.rgb=clamp(q*mul+add,0.,1.)*c.a;";
        }
        o + "o=sort(c);}"
    }
}

impl Image {
    fn lit(f: &Path) -> Option<Image> {
        let mut d = image_webp::WebPDecoder::new(std::io::BufReader::new(std::fs::File::open(f).ok()?)).ok()?;
        let (w, h) = d.dimensions();
        let mut b = vec![0; d.output_buffer_size()?];
        d.read_image(&mut b).ok()?;
        let px = if d.has_alpha() {
            for p in b.chunks_exact_mut(4) { let a = p[3] as u32; for c in &mut p[..3] { *c = ((*c as u32 * a + 127) / 255) as u8; } }
            b
        } else {
            let mut o = Vec::with_capacity(b.len() / 3 * 4);
            for p in b.chunks_exact(3) { o.extend_from_slice(&[p[0], p[1], p[2], 255]); }
            o
        };
        let mut niveaux = vec![(w, h, px)];
        while let Some((w, h, p)) = niveaux.last().filter(|n| n.0 > 1 || n.1 > 1) {
            let (l, m) = ((w / 2).max(1), (h / 2).max(1));
            let mut o = Vec::with_capacity((l * m * 4) as usize);
            for y in 0..m { for x in 0..l {
                let (x0, y0) = ((x * 2).min(w - 1), (y * 2).min(h - 1));
                let (x1, y1) = ((x0 + 1).min(w - 1), (y0 + 1).min(h - 1));
                let at = |x: u32, y: u32| ((y * w + x) * 4) as usize;
                let q = [at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1)];
                for c in 0..4 { o.push(((q.iter().map(|i| p[i + c] as u32).sum::<u32>() + 2) / 4) as u8); }
            } }
            niveaux.push((l, m, o));
        }
        Some(Image { niveaux })
    }
}
