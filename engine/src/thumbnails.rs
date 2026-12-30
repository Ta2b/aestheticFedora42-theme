//! Wallpaper thumbnails: decoded, scaled down and rounded here, outside gnome-shell, then returned as a single sheet.
//! The interface only has one finished image to upload to the graphics card, instead of one per thumbnail.
use serde_json::Value;
use std::{fs, io::BufReader, path::PathBuf, sync::atomic::{AtomicU32, Ordering}};

struct Cell { id: String, x: f32, y: f32, l: f32, h: f32 }
struct Source { w: usize, h: usize, px: Vec<[f32; 3]> }

fn source(id: &str) -> Option<Source> {
    if !id.bytes().all(|c| c.is_ascii_alphanumeric()) { return None }
    let f = fs::File::open(crate::folder_of(id).join("thumbnails").join(format!("{id}.webp"))).ok()?;
    let mut d = image_webp::WebPDecoder::new(BufReader::new(f)).ok()?;
    let ((w, h), step) = (d.dimensions(), if d.has_alpha() { 4 } else { 3 });
    let mut b = vec![0; d.output_buffer_size()?];
    d.read_image(&mut b).ok()?;
    Some(Source { w: w as usize, h: h as usize, px: b.chunks_exact(step).map(|p| [p[0].into(), p[1].into(), p[2].into()]).collect() })
}
/// Exact average of the image over [x0, x1] × [y0, y1], edges counted in proportion.
fn average(s: &Source, x0: f32, x1: f32, y0: f32, y1: f32) -> [f32; 3] {
    let (mut o, mut weight) = ([0.; 3], 0.);
    let bound = |v: f32, n: usize| (v.max(0.) as usize).min(n - 1);
    for y in bound(y0, s.h)..=bound(y1, s.h) {
        let py = (y1.min(y as f32 + 1.) - y0.max(y as f32)).max(1e-4);
        for x in bound(x0, s.w)..=bound(x1, s.w) {
            let p = py * (x1.min(x as f32 + 1.) - x0.max(x as f32)).max(1e-4);
            for (o, c) in o.iter_mut().zip(s.px[y * s.w + x]) { *o += p * c; }
            weight += p;
        }
    }
    o.map(|c| c / weight)
}
/// Paints one cell of the sheet; returns its rows, so that each cell can have its own thread.
fn paint(c: &Cell, r: f32, w: usize, h: usize) -> Option<(usize, usize, usize, Vec<u8>)> {
    let s = source(&c.id)?;
    let (x0, y0) = (c.x.floor().max(0.) as usize, c.y.floor().max(0.) as usize);
    let (x1, y1) = (((c.x + c.l).ceil() as usize).min(w), ((c.y + c.h).ceil() as usize).min(h));
    let k = (s.w as f32 / c.l).min(s.h as f32 / c.h); // image points per pixel: the image covers the cell
    let (dx, dy) = ((s.w as f32 - c.l * k) / 2., (s.h as f32 - c.h * k) / 2.);
    let mut o = Vec::with_capacity((x1 - x0) * (y1 - y0) * 4);
    for y in y0..y1 { for x in x0..x1 {
        let (px, py) = (x as f32 - c.x, y as f32 - c.y);
        // distance to the edge of the rounded rectangle, at the center of the pixel
        let (qx, qy) = ((px + 0.5 - c.l / 2.).abs() - c.l / 2. + r, (py + 0.5 - c.h / 2.).abs() - c.h / 2. + r);
        let a = (0.5 - (qx.max(0.).hypot(qy.max(0.)) + qx.max(qy).min(0.) - r)).clamp(0., 1.);
        if a <= 0. { o.extend([0; 4]); continue }
        let m = average(&s, dx + px * k, dx + (px + 1.) * k, dy + py * k, dy + (py + 1.) * k);
        o.extend(m.map(|v| (v * a + 0.5) as u8)); o.push((a * 255. + 0.5) as u8);
    } }
    Some((x0, y0, x1 - x0, o))
}

/// Request: width `w` and height `h` of the sheet, radius `r`, cells `c` = [wallpaper, x, y, width, height], all in pixels.
/// Reply: the path of a file in memory, in premultiplied red green blue alpha.
pub fn sheet(v: &Value) -> Option<String> {
    let n = |v: &Value| v.as_f64().unwrap_or(0.) as f32;
    let (w, h, r) = (v["w"].as_u64()? as usize, v["h"].as_u64()? as usize, n(&v["r"]));
    if w == 0 || h == 0 || w * h > 1 << 25 { return None }
    let cells: Vec<Cell> = v["c"].as_array()?.iter().filter_map(|c| Some(Cell { id: c[0].as_str()?.into(), x: n(&c[1]), y: n(&c[2]), l: n(&c[3]).max(1.), h: n(&c[4]).max(1.) })).collect();
    let mut o = vec![0u8; w * h * 4];
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get().min(8));
    std::thread::scope(|s| {
        let batches: Vec<_> = cells.chunks(cells.len().div_ceil(threads).max(1)).map(|l| s.spawn(move || l.iter().filter_map(|c| paint(c, r, w, h)).collect::<Vec<_>>())).collect();
        for (x, y, l, px) in batches.into_iter().filter_map(|f| f.join().ok()).flatten() {
            for (i, row) in px.chunks_exact(l * 4).enumerate() { let d = ((y + i) * w + x) * 4; o[d..d + l * 4].copy_from_slice(row); }
        }
    });
    static NO: AtomicU32 = AtomicU32::new(0);
    let d = std::env::var_os("XDG_RUNTIME_DIR").map_or_else(std::env::temp_dir, PathBuf::from);
    let f = d.join(format!("aesthetic-{}-{}.raw", std::process::id(), NO.fetch_add(1, Ordering::Relaxed)));
    fs::write(&f, &o).ok()?;
    f.to_str().map(Into::into)
}
