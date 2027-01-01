//! Wallpaper thumbnails: decoded, downsampled in O(1) per output pixel via a 2D Summed-Area Table,
//! rounded (SDF evaluated only on corner pixels), and returned as a single premultiplied RGBA sheet.
use serde_json::Value;
use std::{
    fs,
    io::BufReader,
    path::PathBuf,
    sync::atomic::{AtomicU32, Ordering},
};

struct Cell {
    id: String,
    x: f32,
    y: f32,
    l: f32,
    h: f32,
}

/// 2D Summed-Area Table (integral image) over RGB channels, dimensions `(w + 1) × (h + 1)`.
struct Sat {
    w: usize,
    h: usize,
    stride: usize,
    sum: Vec<[u32; 3]>,
}

impl Sat {
    fn from_rgb_or_rgba(w: usize, h: usize, data: &[u8], step: usize) -> Self {
        let stride = w + 1;
        let mut sum = vec![[0u32; 3]; stride * (h + 1)];
        for y in 0..h {
            let mut row_acc = [0u32; 3];
            let src_row = &data[y * w * step..(y + 1) * w * step];
            let prev_row = y * stride;
            let cur_row = (y + 1) * stride;
            for x in 0..w {
                let p = &src_row[x * step..x * step + 3];
                row_acc[0] += u32::from(p[0]);
                row_acc[1] += u32::from(p[1]);
                row_acc[2] += u32::from(p[2]);
                sum[cur_row + x + 1][0] = sum[prev_row + x + 1][0] + row_acc[0];
                sum[cur_row + x + 1][1] = sum[prev_row + x + 1][1] + row_acc[1];
                sum[cur_row + x + 1][2] = sum[prev_row + x + 1][2] + row_acc[2];
            }
        }
        Self { w, h, stride, sum }
    }

    /// Continuous bilinear sample of the integral image at `(x, y)` in `[0, w] × [0, h]`.
    /// Uses `f64` to avoid `f32` precision loss when subtracting large prefix sums.
    #[inline]
    fn sample(&self, x: f64, y: f64) -> [f64; 3] {
        let xc = x.clamp(0.0, self.w as f64);
        let yc = y.clamp(0.0, self.h as f64);
        let x0 = xc.floor() as usize;
        let y0 = yc.floor() as usize;
        let x1 = (x0 + 1).min(self.w);
        let y1 = (y0 + 1).min(self.h);
        let fx = xc - x0 as f64;
        let fy = yc - y0 as f64;

        let p00 = self.sum[y0 * self.stride + x0];
        let p10 = self.sum[y0 * self.stride + x1];
        let p01 = self.sum[y1 * self.stride + x0];
        let p11 = self.sum[y1 * self.stride + x1];

        let w00 = (1.0 - fx) * (1.0 - fy);
        let w10 = fx * (1.0 - fy);
        let w01 = (1.0 - fx) * fy;
        let w11 = fx * fy;

        [
            p00[0] as f64 * w00 + p10[0] as f64 * w10 + p01[0] as f64 * w01 + p11[0] as f64 * w11,
            p00[1] as f64 * w00 + p10[1] as f64 * w10 + p01[1] as f64 * w01 + p11[1] as f64 * w11,
            p00[2] as f64 * w00 + p10[2] as f64 * w10 + p01[2] as f64 * w01 + p11[2] as f64 * w11,
        ]
    }

    /// O(1) exact box average over `[x0, x1] × [y0, y1]`.
    #[inline]
    fn average(&self, x0: f32, x1: f32, y0: f32, y1: f32) -> [f32; 3] {
        let ax0 = (x0 as f64).clamp(0.0, self.w as f64);
        let ax1 = (x1 as f64).clamp(ax0, self.w as f64);
        let ay0 = (y0 as f64).clamp(0.0, self.h as f64);
        let ay1 = (y1 as f64).clamp(ay0, self.h as f64);
        let area = ((ax1 - ax0) * (ay1 - ay0)).max(1e-9);
        let inv = 1.0 / area;

        let s11 = self.sample(ax1, ay1);
        let s01 = self.sample(ax0, ay1);
        let s10 = self.sample(ax1, ay0);
        let s00 = self.sample(ax0, ay0);
        [
            ((s11[0] - s01[0] - s10[0] + s00[0]) * inv) as f32,
            ((s11[1] - s01[1] - s10[1] + s00[1]) * inv) as f32,
            ((s11[2] - s01[2] - s10[2] + s00[2]) * inv) as f32,
        ]
    }
}

fn load_sat(id: &str) -> Option<Sat> {
    if !id.bytes().all(|c| c.is_ascii_alphanumeric()) {
        return None;
    }
    let f = fs::File::open(
        crate::folder_of(id)
            .join("thumbnails")
            .join(format!("{id}.webp")),
    )
    .ok()?;
    let mut d = image_webp::WebPDecoder::new(BufReader::new(f)).ok()?;
    let ((w, h), step) = (d.dimensions(), if d.has_alpha() { 4 } else { 3 });
    let mut b = vec![0; d.output_buffer_size()?];
    d.read_image(&mut b).ok()?;
    Some(Sat::from_rgb_or_rgba(w as usize, h as usize, &b, step))
}

fn paint_sat(s: &Sat, c: &Cell, r: f32, w: usize, h: usize) -> (usize, usize, usize, Vec<u8>) {
    let (x0, y0) = (c.x.floor().max(0.) as usize, c.y.floor().max(0.) as usize);
    let (x1, y1) = (
        ((c.x + c.l).ceil() as usize).min(w),
        ((c.y + c.h).ceil() as usize).min(h),
    );
    let cw = x1.saturating_sub(x0);
    let ch = y1.saturating_sub(y0);
    let k = (s.w as f32 / c.l).min(s.h as f32 / c.h);
    let (dx, dy) = ((s.w as f32 - c.l * k) * 0.5, (s.h as f32 - c.h * k) * 0.5);
    let half_l = c.l * 0.5;
    let half_h = c.h * 0.5;
    let inner_l = half_l - r;
    let inner_h = half_h - r;

    let mut o = vec![0u8; cw * ch * 4];
    for ry in 0..ch {
        let py = (y0 + ry) as f32 - c.y;
        let qy = (py + 0.5 - half_h).abs() - inner_h;
        let sy0 = dy + py * k;
        let sy1 = sy0 + k;
        let row_out = &mut o[ry * cw * 4..(ry + 1) * cw * 4];
        for rx in 0..cw {
            let px = (x0 + rx) as f32 - c.x;
            let qx = (px + 0.5 - half_l).abs() - inner_l;
            // Fast path: interior pixels are strictly opaque, no hypot() needed!
            let a = if qx <= 0.0 && qy <= 0.0 {
                if qx.max(qy) - r <= -0.5 {
                    1.0
                } else {
                    (0.5 - (qx.max(qy) - r)).clamp(0.0, 1.0)
                }
            } else {
                let dist = qx.max(0.0).hypot(qy.max(0.0)) + qx.max(qy).min(0.0) - r;
                (0.5 - dist).clamp(0.0, 1.0)
            };
            if a <= 0.0 {
                continue;
            }
            let sx0 = dx + px * k;
            let m = s.average(sx0, sx0 + k, sy0, sy1);
            let di = rx * 4;
            row_out[di] = (m[0] * a + 0.5).clamp(0.0, 255.0) as u8;
            row_out[di + 1] = (m[1] * a + 0.5).clamp(0.0, 255.0) as u8;
            row_out[di + 2] = (m[2] * a + 0.5).clamp(0.0, 255.0) as u8;
            row_out[di + 3] = (a * 255.0 + 0.5) as u8;
        }
    }
    (x0, y0, cw, o)
}

fn paint(c: &Cell, r: f32, w: usize, h: usize) -> Option<(usize, usize, usize, Vec<u8>)> {
    let s = load_sat(&c.id)?;
    Some(paint_sat(&s, c, r, w, h))
}

/// Request: width `w` and height `h` of the sheet, radius `r`, cells `c` = [wallpaper, x, y, width, height], all in pixels.
/// Reply: path of a file in `$XDG_RUNTIME_DIR` (RAM tmpfs), premultiplied RGBA8.
pub fn sheet(v: &Value) -> Option<String> {
    let n = |v: &Value| v.as_f64().unwrap_or(0.) as f32;
    let (w, h, r) = (v["w"].as_u64()? as usize, v["h"].as_u64()? as usize, n(&v["r"]));
    if w == 0 || h == 0 || w * h > 1 << 25 {
        return None;
    }
    let cells: Vec<Cell> = v["c"]
        .as_array()?
        .iter()
        .filter_map(|c| {
            Some(Cell {
                id: c[0].as_str()?.into(),
                x: n(&c[1]),
                y: n(&c[2]),
                l: n(&c[3]).max(1.),
                h: n(&c[4]).max(1.),
            })
        })
        .collect();
    let mut o = vec![0u8; w * h * 4];
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get().min(8));
    std::thread::scope(|s| {
        let batches: Vec<_> = cells
            .chunks(cells.len().div_ceil(threads).max(1))
            .map(|l| {
                s.spawn(move || {
                    l.iter()
                        .filter_map(|c| paint(c, r, w, h))
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        for (x, y, l, px) in batches.into_iter().filter_map(|f| f.join().ok()).flatten() {
            for (i, row) in px.chunks_exact(l * 4).enumerate() {
                let d = ((y + i) * w + x) * 4;
                o[d..d + l * 4].copy_from_slice(row);
            }
        }
    });
    static NO: AtomicU32 = AtomicU32::new(0);
    let d = std::env::var_os("XDG_RUNTIME_DIR").map_or_else(std::env::temp_dir, PathBuf::from);
    let f = d.join(format!(
        "aesthetic-{}-{}.raw",
        std::process::id(),
        NO.fetch_add(1, Ordering::Relaxed)
    ));
    fs::write(&f, &o).ok()?;
    f.to_str().map(Into::into)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sat_average_and_rounded_corners() {
        let (w, h) = (32usize, 32usize);
        let mut rgb = vec![0u8; w * h * 3];
        for y in 0..h {
            for x in 0..w {
                let i = (y * w + x) * 3;
                rgb[i] = 200;
                rgb[i + 1] = 100;
                rgb[i + 2] = 50;
            }
        }
        let sat = Sat::from_rgb_or_rgba(w, h, &rgb, 3);
        let m = sat.average(0.0, 32.0, 0.0, 32.0);
        assert!((m[0] - 200.0).abs() < 0.01);
        assert!((m[1] - 100.0).abs() < 0.01);
        assert!((m[2] - 50.0).abs() < 0.01);

        let cell = Cell { id: "t".into(), x: 0.0, y: 0.0, l: 16.0, h: 16.0 };
        let (_, _, cw, px) = paint_sat(&sat, &cell, 5.0, 16, 16);
        assert_eq!(cw, 16);
        // Far corner must be transparent
        assert_eq!(px[3], 0);
        // Center pixel must be fully opaque and exact color
        let center = (8 * 16 + 8) * 4;
        assert_eq!(px[center + 3], 255);
        assert_eq!(px[center], 200);
        assert_eq!(px[center + 1], 100);
        assert_eq!(px[center + 2], 50);
    }

    #[test]
    fn sat_preserves_precision_on_bright_thumbnail_corner() {
        let (w, h) = (320usize, 180usize);
        let rgb = vec![255u8; w * h * 3];
        let sat = Sat::from_rgb_or_rgba(w, h, &rgb, 3);
        let m = sat.average(318.25, 319.75, 178.25, 179.75);
        for c in m {
            assert!((c - 255.0).abs() < 1e-4, "expected 255.0, got {c}");
        }
    }
}
