// Les fonds : ceux fournis, et ceux que chacun ajoute avec « bureau ajoute image.jpg ». Sert à l'interface comme à la commande.
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {FR, mot} from './langue.js';

/** Fonds ajoutés à la main : gardés à part, une mise à jour ne les touche pas. Le programme des fonds les cherche au même endroit. */
export const PERSO = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'share', 'bureau']);
const LISTE = `${PERSO}/fonds.json`, L = 2560, H = 1440;
const lis = f => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(f)[1]));
export function miens() { try { return lis(LISTE); } catch { return {fonds: {}, rayons: {encre: [], bandes: [], ciel: []}}; } }

/** Tous les fonds, dans la langue de la session. Chacun sait dans quel dossier sont ses images. */
export function catalogue(donnees) {
    const tout = lis(`${donnees}/fonds.json`), plus = miens();
    for (const [c, dossier] of [[tout, donnees], [plus, PERSO]]) for (const f of Object.values(c.fonds)) { f.dossier = dossier; if (!FR && f.en) [f.titre, f.info] = f.en; }
    Object.assign(tout.fonds, plus.fonds);
    for (const s of Object.keys(tout.rayons)) tout.rayons[s].push(...plus.rayons[s] ?? []);
    return tout;
}

const POUSSIERE = {encre: '#eceae4', bandes: '#eee2c7', ciel: '#ffe3f2'};
function ecrit(c) { GLib.mkdir_with_parents(PERSO, 0o755); GLib.file_set_contents(LISTE, JSON.stringify(c)); }
/** Recadre une image en 16:9, au plus en 2560 × 1440, et l'ajoute aux fonds d'un style. Rend son titre. */
export function ajoute(chemin, style) {
    if (!GdkPixbuf.Pixbuf.get_formats().some(f => f.get_name() === 'webp' && f.is_writable())) throw new Error(mot('GdkPixbuf ne sait pas écrire le WebP sur ce système : installe webp-pixbuf-loader', 'GdkPixbuf cannot write WebP on this system: install webp-pixbuf-loader'));
    const image = GdkPixbuf.Pixbuf.new_from_file(chemin).apply_embedded_orientation(), {width: w, height: h} = image;
    const l = Math.min(w, Math.round(h * L / H)), k = Math.min(h, Math.round(w * H / L)), e = Math.min(1, L / l);
    const coupe = image.new_subpixbuf(Math.floor((w - l) / 2), Math.floor((h - k) / 2), l, k), rend = (a, b) => coupe.scale_simple(a, b, GdkPixbuf.InterpType.HYPER);
    const id = `p${GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, new GLib.Bytes(GLib.file_get_contents(chemin)[1])).slice(0, 10)}${style[0]}`;
    for (const d of [`fonds/${id}`, 'vignettes']) GLib.mkdir_with_parents(`${PERSO}/${d}`, 0o755);
    (e < 1 ? rend(L, H) : coupe).savev(`${PERSO}/fonds/${id}/0.webp`, 'webp', ['quality'], ['90']);
    rend(320, 180).savev(`${PERSO}/vignettes/${id}.webp`, 'webp', ['quality'], ['82']);
    const nom = GLib.path_get_basename(chemin).replace(/\.[^.]+$/, '').replace(/[-_\s]+/g, ' ').trim(), titre = nom[0].toUpperCase() + nom.slice(1), c = miens();
    c.fonds[id] = {titre, info: 'Ton image, avec un peu de poussière', en: [titre, 'Your own image, with a little dust'], plans: [[0, 0, 1, 1]], zoom: 1.05, L: [{z: 10}],
        P: [{at: 0, k: 'dust', n: 46, c: POUSSIERE[style], a: .45, s: [1.5, 5], v: [.8, -.8, 1], z: 26}]};
    if (!c.rayons[style].includes(id)) c.rayons[style].push(id);
    ecrit(c); return titre;
}
/** Retire un fond ajouté, d'après son titre. */
export function oublie(titre) {
    const c = miens(), l = Object.entries(c.fonds).filter(([, f]) => f.titre.toLowerCase() === titre.toLowerCase()); if (!l.length) return false;
    for (const [id] of l) { delete c.fonds[id]; for (const s in c.rayons) c.rayons[s] = c.rayons[s].filter(x => x !== id); }
    ecrit(c);
    for (const [id] of l) for (const f of [`fonds/${id}/0.webp`, `fonds/${id}`, `vignettes/${id}.webp`]) try { Gio.File.new_for_path(`${PERSO}/${f}`).delete(null); } catch { /* déjà parti */ }
    return true;
}
