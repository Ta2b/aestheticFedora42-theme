// Wallpapers: the ones provided, and the ones added with "aesthetic add image.jpg". Used by both the interface and the command.
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {FR} from './i18n.js';

/** Wallpapers added by hand: kept apart, an update does not touch them. The wallpaper program looks for them in the same place. */
export const PERSONAL = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'share', 'aesthetic']);
const LIST = `${PERSONAL}/wallpapers.json`, L = 2560, H = 1440;
const readJson = f => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(f)[1]));
export function own() { try { return readJson(LIST); } catch { return {wallpapers: {}, styles: {ink: [], bands: [], sky: []}}; } }

/** All the wallpapers, in the language of the session. Each one knows which folder holds its images. */
export function catalogue(assets) {
    const all = readJson(`${assets}/wallpapers.json`), plus = own();
    for (const [c, folder] of [[all, assets], [plus, PERSONAL]]) for (const f of Object.values(c.wallpapers)) { f.folder = folder; if (FR && f.fr) [f.title, f.info] = f.fr; }
    Object.assign(all.wallpapers, plus.wallpapers);
    for (const s of Object.keys(all.styles)) all.styles[s].push(...plus.styles[s] ?? []);
    return all;
}

const DUST = {ink: '#eceae4', bands: '#eee2c7', sky: '#ffe3f2'};
function save(c) { GLib.mkdir_with_parents(PERSONAL, 0o755); GLib.file_set_contents(LIST, JSON.stringify(c)); }
/** Crops an image to 16:9, at most 2560 × 1440, and adds it to the wallpapers of a style. Returns its title. */
export function add(path, style) {
    if (!GdkPixbuf.Pixbuf.get_formats().some(f => f.get_name() === 'webp' && f.is_writable())) throw new Error('GdkPixbuf cannot write WebP on this system: install webp-pixbuf-loader');
    const image = GdkPixbuf.Pixbuf.new_from_file(path).apply_embedded_orientation(), {width: w, height: h} = image;
    const l = Math.min(w, Math.round(h * L / H)), k = Math.min(h, Math.round(w * H / L)), e = Math.min(1, L / l);
    const cropped = image.new_subpixbuf(Math.floor((w - l) / 2), Math.floor((h - k) / 2), l, k), resize = (a, b) => cropped.scale_simple(a, b, GdkPixbuf.InterpType.HYPER);
    const id = `p${GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, new GLib.Bytes(GLib.file_get_contents(path)[1])).slice(0, 10)}${style[0]}`;
    for (const d of [`wallpapers/${id}`, 'thumbnails']) GLib.mkdir_with_parents(`${PERSONAL}/${d}`, 0o755);
    (e < 1 ? resize(L, H) : cropped).savev(`${PERSONAL}/wallpapers/${id}/0.webp`, 'webp', ['quality'], ['90']);
    resize(320, 180).savev(`${PERSONAL}/thumbnails/${id}.webp`, 'webp', ['quality'], ['82']);
    const name = GLib.path_get_basename(path).replace(/\.[^.]+$/, '').replace(/[-_\s]+/g, ' ').trim(), title = name[0].toUpperCase() + name.slice(1), c = own();
    c.wallpapers[id] = {title, info: 'Your own image, with a little dust', fr: [title, 'Ton image, avec un peu de poussière'], layers: [[0, 0, 1, 1]], zoom: 1.05, motion: [{z: 10}],
        particles: [{at: 0, k: 'dust', n: 46, c: DUST[style], a: .45, s: [1.5, 5], v: [.8, -.8, 1], z: 26}]};
    if (!c.styles[style].includes(id)) c.styles[style].push(id);
    save(c); return title;
}
/** Removes an added wallpaper, by its title. */
export function forget(title) {
    const c = own(), l = Object.entries(c.wallpapers).filter(([, f]) => f.title.toLowerCase() === title.toLowerCase()); if (!l.length) return false;
    for (const [id] of l) { delete c.wallpapers[id]; for (const s in c.styles) c.styles[s] = c.styles[s].filter(x => x !== id); }
    save(c);
    for (const [id] of l) for (const f of [`wallpapers/${id}/0.webp`, `wallpapers/${id}`, `thumbnails/${id}.webp`]) try { Gio.File.new_for_path(`${PERSONAL}/${f}`).delete(null); } catch { /* already gone */ }
    return true;
}
