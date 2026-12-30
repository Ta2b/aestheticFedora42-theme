//! Reads the description of a wallpaper (assets/wallpapers.json) and turns it into draws ready for the graphics card.
use serde_json::Value;
use std::{f64::consts::PI, path::Path};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind { Image, Particles, Mist }

const FX: usize = 12;
/// Sizes of the uniform blocks, in floats (std140). The first 4 carry the circular reveal.
const U_LAYER: usize = 4 + 20;
const U_PARTICLES: usize = 4 + 28;
const U_MIST: usize = 4 + 20;

/// One draw: an image layer, a cloud of particles or a sheet of mist.
pub struct Draw {
    pub kind: Kind,
    pub image: usize,
    pub instances: u32,
    pub u: Vec<f32>,
    /// end of the graphics card program, written for this layer
    pub code: String,
    /// parallax strength at the top and at the bottom of the layer
    z: [f64; 2],
    bob: [f64; 5],
}

/// An image and its successive reductions, in premultiplied alpha.
pub struct Image { pub levels: Vec<(u32, u32, Vec<u8>)> }

pub struct Scene { pub draws: Vec<Draw>, pub images: Vec<Image>, zoom: f32 }

/// The description of a wallpaper, read every time: the list can change along the way.
fn details(id: &str) -> Option<Value> {
    let f = crate::folder_of(id).join("wallpapers.json");
    let mut c: Value = std::fs::read(&f).ok().and_then(|b| serde_json::from_slice(&b).ok()).or_else(|| { eprintln!("wallpaper: cannot read {}", f.display()); None })?;
    Some(c["wallpapers"][id].take())
}

fn n(v: &Value, i: usize) -> f64 { v[i].as_f64().unwrap_or(0.) }
fn or(v: f64, d: f64) -> f64 { if v == 0. { d } else { v } }
fn field(v: &Value, k: &str, d: f64) -> f64 { v[k].as_f64().unwrap_or(d) }
fn color(o: &mut [f32], hex: &str, a: f64) {
    for i in 0..3 { o[i] = u8::from_str_radix(hex.get(1 + 2 * i..3 + 2 * i).unwrap_or("ff"), 16).unwrap_or(255) as f32 / 255.; }
    o[3] = a as f32;
}
fn put(o: &mut [f32], v: &[f64]) { for (o, v) in o.iter_mut().zip(v) { *o = *v as f32; } }

fn particle_kind(k: &str) -> f64 { ["dust", "rain", "ember", "petal", "strand", "smoke", "line"].iter().position(|e| *e == k).unwrap_or(0) as f64 }

impl Scene {
    pub fn load(id: &str) -> Option<Scene> {
        let o = &details(id)?;
        let boxes = o["layers"].as_array()?;
        let mut draws = Vec::new();
        particles(&o["particles"], -1, &mut draws);
        for (i, b) in boxes.iter().enumerate() {
            draws.push(layer(i, b, &o["motion"][i]));
            particles(&o["particles"], i as i64, &mut draws);
        }
        let folder = crate::folder_of(id).join("wallpapers").join(id);
        // one thread per layer: decoding, premultiplication and reductions
        let images: Option<Vec<Image>> = std::thread::scope(|s| {
            let threads: Vec<_> = (0..boxes.len()).map(|i| { let f = folder.join(format!("{i}.webp")); s.spawn(move || Image::read(&f)) }).collect();
            threads.into_iter().map(|f| f.join().ok().flatten()).collect()
        });
        let images = images?;
        for d in draws.iter_mut().filter(|d| d.kind == Kind::Image) {
            // reduction level used to measure local contrast
            d.u[4 + 18] = (images[d.image].levels[0].0 as f32 / d.u[4 + 2] / 1920. * 22.).log2();
        }
        Some(Scene { draws, images, zoom: field(o, "zoom", 1.05) as f32 })
    }

    /// Completes the uniform blocks for time `t`, the mouse at (mx, my) and the reveal `rv`.
    pub fn animate(&mut self, t: f64, mx: f64, my: f64, rv: [f32; 4]) {
        for d in &mut self.draws {
            let [bx, by, bv, bp, br] = d.bob;
            let (bx, by) = (bx * (t * bv + bp).sin() / 1920., by * (t * bv * br + bp).sin() / 1080.);
            let shift = |z: f64| [(-mx * z / 1920. + bx) as f32, (-my * z * 0.62 / 1080. + by) as f32];
            let (h, b) = (shift(d.z[0]), shift(d.z[1]));
            d.u[..4].copy_from_slice(&rv);
            let f = &mut d.u[4..];
            match d.kind {
                Kind::Image => { f[8..10].copy_from_slice(&h); f[10..12].copy_from_slice(&b); f[14] = self.zoom; f[15] = t as f32; }
                Kind::Particles => { f[12] = t as f32; f[15] = self.zoom; f[16..18].copy_from_slice(&h); }
                Kind::Mist => { f[..2].copy_from_slice(&h); f[2] = self.zoom; f[3] = t as f32; }
            }
        }
    }
}

fn particles(list: &Value, after: i64, out: &mut Vec<Draw>) {
    for p in list.as_array().into_iter().flatten() {
        if p["at"].as_i64().unwrap_or(0) != after { continue; }
        let k = p["k"].as_str().unwrap_or("");
        let (alpha, add) = (field(p, "a", 1.), field(p, "add", 1.));
        let c = p["c"].as_str().unwrap_or("#ffffff");
        let z = field(p, "z", 0.);
        let mut d = Draw { kind: Kind::Mist, image: 0, instances: 1, u: vec![0.; U_MIST], code: String::new(), z: [z, z], bob: [0., 0., 0., 0., 1.] };
        if k == "mist" || k == "rays" {
            let f = &mut d.u[4..];
            put(&mut f[4..], &[1., add, (k == "rays") as u8 as f64]);
            color(&mut f[8..], c, alpha);
            if k == "mist" {
                put(&mut f[12..], &[n(&p["y"], 0) / 100., n(&p["y"], 1) / 100., field(p, "s", 3.), field(p, "f", 12.) / 100., field(p, "v", 0.03)]);
            } else {
                put(&mut f[12..], &[field(p, "x", 0.) / 100., field(p, "y", 0.) / 100., field(p, "r0", 1.) / 100., field(p, "r", 0.) / 100., field(p, "s", 14.), field(p, "v", 0.15)]);
            }
        } else {
            d.kind = Kind::Particles;
            d.instances = field(p, "n", 0.) as u32;
            d.u = vec![0.; U_PARTICLES];
            let f = &mut d.u[4..];
            let (v, s, q) = (&p["v"], &p["s"], if k == "strand" { 1. } else { 100. });
            put(f, &if p["box"].is_array() { std::array::from_fn(|i| n(&p["box"], i) / 100.) } else { [0., 0., 1., 1.] });
            put(&mut f[4..], &[n(v, 0) / 100., n(v, 1) / 100., n(v, 2) / q, or(n(v, 3), 1.)]);
            put(&mut f[8..], &[n(s, 0) / 1920., n(s, 1) / 1920., d.instances as f64, field(p, "seed", (after + 1) as f64 * 1.37)]);
            put(&mut f[13..], &[16. / 9., particle_kind(k)]);
            put(&mut f[18..], &[add, 1.]);
            color(&mut f[20..], c, alpha);
            color(&mut f[24..], p["c2"].as_str().unwrap_or(c), alpha);
        }
        out.push(d);
    }
}

fn layer(i: usize, b: &Value, l: &Value) -> Draw {
    let (x, y, w, h) = (n(b, 0), n(b, 1), n(b, 2), n(b, 3));
    let z = &l["z"];
    let z = if z.is_array() { [n(z, 0), n(z, 1)] } else { [z.as_f64().unwrap_or(0.); 2] };
    let mut bob: [f64; 5] = std::array::from_fn(|k| n(&l["bob"], k));
    bob[4] = or(bob[4], 1.);
    let mut u = vec![0.; U_LAYER];
    let f = &mut u[4..];
    put(f, &[x, y, w, h]);
    // the layer overflows the screen where it touches its edge, so that it never uncovers it
    let quad = if i == 0 { [-0.02, -0.02, 1.04, 1.04] } else {
        const M: f64 = 0.006;
        let (x0, y0) = (if x < 0.004 { -0.03 } else { x - M }, if y < 0.004 { -0.03 } else { y - M });
        let (x1, y1) = (if x + w > 0.996 { 1.03 } else { x + w + M }, if y + h > 0.996 { 1.03 } else { y + h + M });
        [x0, y0, x1 - x0, y1 - y0]
    };
    put(&mut f[4..], &quad);
    let yr = &l["y"];
    put(&mut f[12..], &if yr.is_array() { [n(yr, 0) / 100., n(yr, 1) / 100.] } else { [0., 1.] });
    let fx = l["fx"].as_array().map_or(&[][..], |v| &v[..v.len().min(FX)]);
    put(&mut f[16..], &[field(l, "T", 24.), 1.]);
    let mut program = Program::default();
    for (j, e) in fx.iter().enumerate() {
        let (k, r) = (e[0].as_str().unwrap_or(""), &e[1]);
        let p = |i: usize| n(e, i + 2);
        let mut rg: [f64; 4] = std::array::from_fn(|c| n(r, c) / 100.);
        let (a, b): ([f64; 3], [f64; 4]) = match k {
            "sway" => ([p(0), p(1), 0.], [p(2) / 100., p(3) / 100., or(p(4), 10.) / 100., 0.]),
            "rip" => ([p(0), p(1), or(p(2), 20.)], [0.; 4]),
            "flow" => ([p(0) / 100., p(1) / 100., e[4].as_f64().unwrap_or(1.) / 100.], [0.; 4]),
            "rad" | "swirl" => ([p(0), 0., 0.], [p(1) / 100., p(2) / 100., 0., 0.]),
            "glow" => ([p(0), p(1), p(2)], [p(3), or(p(4), j as f64 * 3.1), 0., 0.]),
            "win" | "tw" => ([p(0), p(1), p(2)], [p(3), 0., 0., 0.]),
            "sheen" => ([p(0), p(1), or(p(2), 0.18)], [p(3), p(4) * PI / 180., or(p(5), 4.5), 0.]),
            "rot" => {
                // the whole layer rotates: its frame must contain the circle
                let ra = rg[2];
                put(&mut f[4..], &[rg[0] - ra, rg[1] - ra * 1.78, 2. * ra, 2. * ra * 1.78]);
                ([p(0), p(1), 0.], [p(2) * PI / 180., or(p(3), 1.), 0., 0.])
            }
            "grid" => { rg[1] = n(r, 1); ([p(0), p(1), p(2)], [0.; 4]) }
            _ => ([p(0), p(1), p(2)], [0.; 4]),
        };
        program.add(k, &[0., a[0], a[1], a[2]], &rg, &b);
    }
    Draw { kind: Kind::Image, image: i, instances: 1, u, code: program.finish(), z, bob }
}

/// Writes the `main()` of a layer: its effects, in order, with their values as constants.
#[derive(Default)]
struct Program { motion: String, light: String, clipped: bool, flows: bool, around: bool, sampling: Option<String> }
impl Program {
    fn add(&mut self, k: &str, a: &[f64; 4], r: &[f64; 4], b: &[f64; 4]) {
        let v = |x: &[f64; 4]| format!("vec4({:?},{:?},{:?},{:?})", x[0] as f32, x[1] as f32, x[2] as f32, x[3] as f32);
        let (a, r, b) = (v(a), v(r), v(b));
        match k {
            "rot" => { self.clipped = true; self.motion += &format!("rot({a},{r},{b},p);") }
            "sway" | "rip" | "br" | "vib" | "grass" | "mv" => self.motion += &format!("{k}({a},{r},{b},d);"),
            "flow" | "rad" | "swirl" => { self.flows = true; self.motion += &format!("{k}({a},{r},{b},V);") }
            "glow" => self.light += &format!("glow({a},{r},{b},p,l,mul);"),
            "win" | "tw" => { self.around = true; self.light += &format!("{k}({a},{r},{b},p,l,lb,pt,mul);") }
            "sheen" => self.light += &format!("sheen({a},{r},{b},p,q,l,add);"),
            "flash" => self.light += &format!("flash({a},{r},{b},p,q,add);"),
            "grid" => self.sampling = Some(format!("GRID({a},{r},p)")),
            "ribs" => self.sampling = Some(format!("ribs({a},p)")),
            _ => {}
        }
    }
    fn finish(self) -> String {
        let s = if self.clipped { "SC" } else { "S" };
        let mut o = format!("void main(){{gx=dFdx(uv)/uBox.zw;gy=dFdy(uv)/uBox.zw;vec2 p=uv,d=vec2(0),V=vec2(0);{}p+=d;vec4 c;", self.motion);
        o += &match self.sampling {
            Some(l) => format!("c={};", l.replace("GRID", if self.clipped { "gridC" } else { "grid" })),
            // the image flows: two shifted copies take turns without a visible seam
            None if self.flows => format!("if(dot(V,V)>1e-9){{float f1=fract(t/uT),f2=fract(t/uT+.5);c=mix({s}(p-V*(f1-.5)),{s}(p-V*(f2-.5)),smoothstep(0.,1.,abs(1.-2.*f1)));}}else c={s}(p);"),
            None => format!("c={s}(p);"),
        };
        if !self.light.is_empty() {
            o += "vec3 q=c.rgb/max(c.a,1e-3),add=vec3(0);float l=lum(c),mul=1.;";
            if self.around { o += "float lb=around(p),pt=smoothstep(.05,.16,l-lb);" }
            o += &self.light;
            o += "c.rgb=clamp(q*mul+add,0.,1.)*c.a;";
        }
        o + "o=finish(c);}"
    }
}

impl Image {
    fn read(f: &Path) -> Option<Image> {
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
        let mut levels = vec![(w, h, px)];
        while let Some((w, h, p)) = levels.last().filter(|n| n.0 > 1 || n.1 > 1) {
            let (l, m) = ((w / 2).max(1), (h / 2).max(1));
            let mut o = Vec::with_capacity((l * m * 4) as usize);
            for y in 0..m { for x in 0..l {
                let (x0, y0) = ((x * 2).min(w - 1), (y * 2).min(h - 1));
                let (x1, y1) = ((x0 + 1).min(w - 1), (y0 + 1).min(h - 1));
                let at = |x: u32, y: u32| ((y * w + x) * 4) as usize;
                let q = [at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1)];
                for c in 0..4 { o.push(((q.iter().map(|i| p[i + c] as u32).sum::<u32>() + 2) / 4) as u8); }
            } }
            levels.push((l, m, o));
        }
        Some(Image { levels })
    }
}
