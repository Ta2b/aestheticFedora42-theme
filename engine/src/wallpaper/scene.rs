//! Reads the description of a wallpaper (assets/wallpapers.json) and turns it into GPU-ready draws.
//! Image decoding uses runtime-dispatched AVX2/SSSE3 SIMD for premultiplication and mipmaps.
use crate::simd;
use serde_json::Value;
use std::{f64::consts::PI, path::Path, sync::OnceLock};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Image,
    Particles,
    Mist,
}

const FX: usize = 12;
// std140 uniform block sizes in floats
const U_LAYER: usize = 4 + 24 + FX * 12; // rv + uBox + uQuad + uOff + m1 + m2 + invBox + fxA/R/B[12] = 172
const U_PARTICLES: usize = 4 + 28; // 32
const U_MIST: usize = 4 + 20; // 24

// Offsets inside U_LAYER (in f32s)
const OFF_INV_BOX: usize = 24;
const OFF_FX_A: usize = 28;
const OFF_FX_R: usize = OFF_FX_A + FX * 4;
const OFF_FX_B: usize = OFF_FX_R + FX * 4;

/// Packed Vulkan specialization constant key for `layer.frag`.
/// bit 0: clipped | bit 1: has_motion | bit 2: has_flow | bits 3..=4: sampling (0/1/2)
/// bit 5: has_light | bit 6: has_around
#[inline]
pub fn pack_spec_key(
    clipped: bool,
    has_motion: bool,
    has_flow: bool,
    sampling: u8,
    has_light: bool,
    has_around: bool,
) -> u8 {
    (clipped as u8)
        | ((has_motion as u8) << 1)
        | ((has_flow as u8) << 2)
        | ((sampling & 3) << 3)
        | ((has_light as u8) << 5)
        | ((has_around as u8) << 6)
}

/// One draw: an image layer, a cloud of particles or a sheet of mist.
pub struct Draw {
    pub kind: Kind,
    pub image: usize,
    pub instances: u32,
    pub u: Vec<f32>,
    /// Specialization constants key for `layer.frag` (unused for particles/mist).
    pub spec_key: u8,
    /// Parallax strength at the top and bottom of the layer.
    z: [f64; 2],
    bob: [f64; 5],
}

/// An image and its mipmap pyramid in premultiplied RGBA8.
pub struct Image {
    pub levels: Vec<(u32, u32, Vec<u8>)>,
}

pub struct Scene {
    pub draws: Vec<Draw>,
    pub images: Vec<Image>,
    zoom: f32,
}

fn details(id: &str) -> Option<Value> {
    let dir = crate::folder_of(id);
    if dir == crate::assets() {
        static BUILTIN: OnceLock<Option<Value>> = OnceLock::new();
        let root = BUILTIN.get_or_init(|| {
            let f = crate::assets().join("wallpapers.json");
            std::fs::read(&f)
                .ok()
                .and_then(|b| serde_json::from_slice(&b).ok())
                .or_else(|| {
                    eprintln!("wallpaper: cannot read {}", f.display());
                    None
                })
        });
        let v = root.as_ref()?.get("wallpapers")?.get(id)?;
        return Some(v.clone());
    }
    let f = dir.join("wallpapers.json");
    let mut c: Value = std::fs::read(&f)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .or_else(|| {
            eprintln!("wallpaper: cannot read {}", f.display());
            None
        })?;
    Some(c["wallpapers"][id].take())
}

fn n(v: &Value, i: usize) -> f64 {
    v[i].as_f64().unwrap_or(0.)
}
fn or(v: f64, d: f64) -> f64 {
    if v == 0. { d } else { v }
}
fn field(v: &Value, k: &str, d: f64) -> f64 {
    v[k].as_f64().unwrap_or(d)
}
fn color(o: &mut [f32], hex: &str, a: f64) {
    for i in 0..3 {
        o[i] = u8::from_str_radix(hex.get(1 + 2 * i..3 + 2 * i).unwrap_or("ff"), 16)
            .unwrap_or(255) as f32
            / 255.;
    }
    o[3] = a as f32;
}
fn put(o: &mut [f32], v: &[f64]) {
    for (o, v) in o.iter_mut().zip(v) {
        *o = *v as f32;
    }
}

fn particle_kind(k: &str) -> f64 {
    ["dust", "rain", "ember", "petal", "strand", "smoke", "line"]
        .iter()
        .position(|e| *e == k)
        .unwrap_or(0) as f64
}

fn fx_id(k: &str) -> u32 {
    match k {
        "rot" => 1,
        "sway" => 2,
        "rip" => 3,
        "flow" => 4,
        "rad" => 5,
        "swirl" => 6,
        "br" => 7,
        "vib" => 8,
        "grass" => 9,
        "mv" => 10,
        "glow" => 11,
        "win" => 12,
        "tw" => 13,
        "sheen" => 14,
        "flash" => 15,
        "grid" => 16,
        "ribs" => 17,
        _ => 0,
    }
}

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
        let images: Option<Vec<Image>> = std::thread::scope(|s| {
            let threads: Vec<_> = (0..boxes.len())
                .map(|i| {
                    let f = folder.join(format!("{i}.webp"));
                    s.spawn(move || Image::read(&f))
                })
                .collect();
            threads.into_iter().map(|f| f.join().ok().flatten()).collect()
        });
        let images = images?;
        for d in draws.iter_mut().filter(|d| d.kind == Kind::Image) {
            let bw = d.u[4 + 2].max(1e-4);
            d.u[4 + 18] = (images[d.image].levels[0].0 as f32 / bw / 1920. * 22.).log2();
        }
        Some(Scene {
            draws,
            images,
            zoom: field(o, "zoom", 1.05) as f32,
        })
    }

    pub fn animate(&mut self, t: f64, mx: f64, my: f64, rv: [f32; 4]) {
        for d in &mut self.draws {
            let [bx, by, bv, bp, br] = d.bob;
            let (bx, by) = (
                bx * (t * bv + bp).sin() / 1920.,
                by * (t * bv * br + bp).sin() / 1080.,
            );
            let shift = |z: f64| [(-mx * z / 1920. + bx) as f32, (-my * z * 0.62 / 1080. + by) as f32];
            let (h, b) = (shift(d.z[0]), shift(d.z[1]));
            d.u[..4].copy_from_slice(&rv);
            let f = &mut d.u[4..];
            match d.kind {
                Kind::Image => {
                    f[8..10].copy_from_slice(&h);
                    f[10..12].copy_from_slice(&b);
                    f[14] = self.zoom;
                    f[15] = t as f32;
                }
                Kind::Particles => {
                    f[12] = t as f32;
                    f[15] = self.zoom;
                    f[16..18].copy_from_slice(&h);
                }
                Kind::Mist => {
                    f[..2].copy_from_slice(&h);
                    f[2] = self.zoom;
                    f[3] = t as f32;
                }
            }
        }
    }
}

fn particles(list: &Value, after: i64, out: &mut Vec<Draw>) {
    for p in list.as_array().into_iter().flatten() {
        if p["at"].as_i64().unwrap_or(0) != after {
            continue;
        }
        let k = p["k"].as_str().unwrap_or("");
        let (alpha, add) = (field(p, "a", 1.), field(p, "add", 1.));
        let c = p["c"].as_str().unwrap_or("#ffffff");
        let z = field(p, "z", 0.);
        let mut d = Draw {
            kind: Kind::Mist,
            image: 0,
            instances: 1,
            u: vec![0.; U_MIST],
            spec_key: 0,
            z: [z, z],
            bob: [0., 0., 0., 0., 1.],
        };
        if k == "mist" || k == "rays" {
            let f = &mut d.u[4..];
            put(&mut f[4..], &[1., add, (k == "rays") as u8 as f64]);
            color(&mut f[8..], c, alpha);
            if k == "mist" {
                put(
                    &mut f[12..],
                    &[
                        n(&p["y"], 0) / 100.,
                        n(&p["y"], 1) / 100.,
                        field(p, "s", 3.),
                        field(p, "f", 12.) / 100.,
                        field(p, "v", 0.03),
                    ],
                );
            } else {
                put(
                    &mut f[12..],
                    &[
                        field(p, "x", 0.) / 100.,
                        field(p, "y", 0.) / 100.,
                        field(p, "r0", 1.) / 100.,
                        field(p, "r", 0.) / 100.,
                        field(p, "s", 14.),
                        field(p, "v", 0.15),
                    ],
                );
            }
        } else {
            d.kind = Kind::Particles;
            d.instances = field(p, "n", 0.) as u32;
            if d.instances == 0 {
                continue;
            }
            d.u = vec![0.; U_PARTICLES];
            let f = &mut d.u[4..];
            let (v, s, q) = (&p["v"], &p["s"], if k == "strand" { 1. } else { 100. });
            put(
                f,
                &if p["box"].is_array() {
                    std::array::from_fn(|i| n(&p["box"], i) / 100.)
                } else {
                    [0., 0., 1., 1.]
                },
            );
            put(
                &mut f[4..],
                &[n(v, 0) / 100., n(v, 1) / 100., n(v, 2) / q, or(n(v, 3), 1.)],
            );
            put(
                &mut f[8..],
                &[
                    n(s, 0) / 1920.,
                    n(s, 1) / 1920.,
                    d.instances as f64,
                    field(p, "seed", (after + 1) as f64 * 1.37),
                ],
            );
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
    let z = if z.is_array() {
        [n(z, 0), n(z, 1)]
    } else {
        [z.as_f64().unwrap_or(0.); 2]
    };
    let mut bob: [f64; 5] = std::array::from_fn(|k| n(&l["bob"], k));
    bob[4] = or(bob[4], 1.);
    let mut u = vec![0.; U_LAYER];
    let f = &mut u[4..];
    put(f, &[x, y, w, h]);
    // Precompute reciprocal box dimensions once on CPU to avoid fragment divisions
    u[OFF_INV_BOX] = 1.0 / w.max(1e-6) as f32;
    u[OFF_INV_BOX + 1] = 1.0 / h.max(1e-6) as f32;

    let quad = if i == 0 {
        [-0.02, -0.02, 1.04, 1.04]
    } else {
        const M: f64 = 0.006;
        let (x0, y0) = (
            if x < 0.004 { -0.03 } else { x - M },
            if y < 0.004 { -0.03 } else { y - M },
        );
        let (x1, y1) = (
            if x + w > 0.996 { 1.03 } else { x + w + M },
            if y + h > 0.996 { 1.03 } else { y + h + M },
        );
        [x0, y0, x1 - x0, y1 - y0]
    };
    put(&mut u[8..12], &quad);

    let yr = &l["y"];
    put(
        &mut u[16..18],
        &if yr.is_array() {
            [n(yr, 0) / 100., n(yr, 1) / 100.]
        } else {
            [0., 1.]
        },
    );
    put(&mut u[20..22], &[field(l, "T", 24.), 1.]);

    let fx = l["fx"].as_array().map_or(&[][..], |v| &v[..v.len().min(FX)]);
    let mut clipped = false;
    let mut has_motion = false;
    let mut has_flow = false;
    let mut sampling: u8 = 0;
    let mut has_light = false;
    let mut has_around = false;
    let mut count = 0usize;

    for (j, e) in fx.iter().enumerate() {
        let k = e[0].as_str().unwrap_or("");
        let id = fx_id(k);
        if id == 0 || count >= FX {
            continue;
        }
        let r = &e[1];
        let p = |idx: usize| n(e, idx + 2);
        let mut rg: [f64; 4] = std::array::from_fn(|c| n(r, c) / 100.);
        let (a, bv): ([f64; 3], [f64; 4]) = match k {
            "sway" => (
                [p(0), p(1), 0.],
                [p(2) / 100., p(3) / 100., or(p(4), 10.) / 100., 0.],
            ),
            "rip" => ([p(0), p(1), or(p(2), 20.)], [0.; 4]),
            "flow" => (
                [p(0) / 100., p(1) / 100., e[4].as_f64().unwrap_or(1.) / 100.],
                [0.; 4],
            ),
            "rad" | "swirl" => ([p(0), 0., 0.], [p(1) / 100., p(2) / 100., 0., 0.]),
            "glow" => ([p(0), p(1), p(2)], [p(3), or(p(4), j as f64 * 3.1), 0., 0.]),
            "win" | "tw" => ([p(0), p(1), p(2)], [p(3), 0., 0., 0.]),
            "sheen" => (
                [p(0), p(1), or(p(2), 0.18)],
                [p(3), p(4) * PI / 180., or(p(5), 4.5), 0.],
            ),
            "rot" => {
                let ra = rg[2];
                put(
                    &mut u[8..12],
                    &[rg[0] - ra, rg[1] - ra * 1.78, 2. * ra, 2. * ra * 1.78],
                );
                ([p(0), p(1), 0.], [p(2) * PI / 180., or(p(3), 1.), 0., 0.])
            }
            "grid" => {
                rg[1] = n(r, 1);
                ([p(0), p(1), p(2)], [0.; 4])
            }
            _ => ([p(0), p(1), p(2)], [0.; 4]),
        };

        match id {
            1 => {
                clipped = true;
                has_motion = true;
            }
            2 | 3 | 7 | 8 | 9 | 10 => has_motion = true,
            4..=6 => {
                has_motion = true;
                has_flow = true;
            }
            11 | 14 | 15 => has_light = true,
            12 | 13 => {
                has_light = true;
                has_around = true;
            }
            16 => sampling = 1,
            17 => sampling = 2,
            _ => {}
        }

        let base = count * 4;
        put(&mut u[OFF_FX_A + base..OFF_FX_A + base + 4], &[id as f64, a[0], a[1], a[2]]);
        put(&mut u[OFF_FX_R + base..OFF_FX_R + base + 4], &rg);
        put(&mut u[OFF_FX_B + base..OFF_FX_B + base + 4], &bv);
        count += 1;
    }

    u[23] = count as f32;
    let spec_key = pack_spec_key(clipped, has_motion, has_flow, sampling, has_light, has_around);
    Draw {
        kind: Kind::Image,
        image: i,
        instances: 1,
        u,
        spec_key,
        z,
        bob,
    }
}

impl Image {
    fn read(f: &Path) -> Option<Image> {
        let mut d =
            image_webp::WebPDecoder::new(std::io::BufReader::new(std::fs::File::open(f).ok()?))
                .ok()?;
        let (w, h) = d.dimensions();
        let mut b = vec![0; d.output_buffer_size()?];
        d.read_image(&mut b).ok()?;
        let px = if d.has_alpha() {
            simd::premultiply_rgba_in_place(&mut b);
            b
        } else {
            let mut o = vec![0u8; (w as usize) * (h as usize) * 4];
            simd::rgb_to_rgba_opaque(&b, &mut o);
            o
        };
        let mut levels = vec![(w, h, px)];
        while let Some(&(cw, ch, ref prev)) = levels.last().filter(|n| n.0 > 1 || n.1 > 1) {
            let nw = (cw / 2).max(1);
            let nh = (ch / 2).max(1);
            let mut next = vec![0u8; (nw * nh * 4) as usize];
            simd::downsample_2x2_rgba(prev, cw, ch, &mut next);
            levels.push((nw, nh, next));
        }
        Some(Image { levels })
    }
}
