// Petites pièces de l'interface : textes, icônes au trait, boutons, jauges. Tout le mouvement est confié à Clutter.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GdkPixbuf from 'gi://GdkPixbuf';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';

import {LIGNES} from './icones.js';
import {mot} from './langue.js';
import {PALETTES, rvb} from './palettes.js';

export const DOUX = Clutter.AnimationMode.EASE_OUT_CUBIC;
export const LISSE = Clutter.AnimationMode.EASE_OUT_QUAD;
export const RESSORT = Clutter.AnimationMode.EASE_OUT_EXPO; // sur 462 ms, c'est exactement 1 − e^(−15 t)
const MILIEU = Clutter.ActorAlign.CENTER;

/** Palette du style affiché. */
export let T = PALETTES.encre;
export function teinte(style) { T = PALETTES[style]; }

// ---- grille de l'écran : à 125 %, un trait de 2 couvre 2,5 points ; tout est calé pour qu'il en couvre 3 partout ----
export let E = 1, LW = 2, CALE = 0;
export function echelle(s) { E = s; LW = Math.round(2 * s) / s; CALE = Number.isInteger(2 * s) ? 0 : .25 / s; }
export const pix = v => Math.round(v * E) / E;
export const dessus = v => Math.ceil(v * E - 1e-4) / E;
/** Pose une boîte à bordure bien calée. */
export function cale(x, y, l, h) { const a = pix(x) + CALE, b = pix(y) + CALE; return [a, b, pix(x + l) - CALE - a, pix(y + h) - CALE - b]; }

// ---- mouvement ----
/** Anime des propriétés, avec au besoin une courbe de Bézier [x1, y1, x2, y2]. */
export function glisse(a, props, ms, mode = DOUX, plus = {}) {
    const courbe = Array.isArray(mode) ? mode : null;
    a.ease({...props, ...plus, duration: ms, mode: courbe ? Clutter.AnimationMode.LINEAR : mode});
    if (courbe) {
        const p = (x, y) => new Graphene.Point({x, y});
        for (const n in props) a.get_transition(n.replaceAll('_', '-'))?.set_cubic_bezier_progress(p(courbe[0], courbe[1]), p(courbe[2], courbe[3]));
    }
}
/** Montre ou cache en fondu ; caché, l'acteur ne coûte plus rien. */
export function fondu(a, la, ms, plus = {}) {
    if (la) { a.show(); glisse(a, {opacity: 255}, ms, LISSE, plus); } else if (a.visible) glisse(a, {opacity: 0}, ms, LISSE, {...plus, onComplete: () => a.hide()});
}

/** Immobile, une partie de l'interface n'est plus qu'une image déjà peinte : le fond bouge derrière sans la redessiner. */
export function garde(a) { a.set_offscreen_redirect(Clutter.OffscreenRedirect.ON_IDLE); return a; }

// ---- boîtes ----
export function rang(props = {}, ...enfants) { return remplit(new St.BoxLayout({y_align: MILIEU, ...props}), enfants); }
export function pile(props = {}, ...enfants) { return remplit(new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, ...props}), enfants); }
/** Placement libre. Sans habillage demandé, un acteur simple suffit : GNOME n'a ni style à lui chercher, ni fond à lui peindre. */
export function plan(props = {}, ...enfants) { return remplit(new (HABITS.some(k => k in props) ? St.Widget : Clutter.Actor)({layout_manager: new Clutter.FixedLayout(), ...props}), enfants); }
const HABITS = ['style_class', 'style', 'track_hover', 'can_focus', 'accessible_name'];
export function calque(props = {}, ...enfants) { return remplit(new St.Widget({layout_manager: new Clutter.BinLayout(), ...props}), enfants); }
function remplit(b, enfants) { for (const e of enfants) if (e) b.add_child(e); bouts(b); return b; }
/** GNOME étiquette le premier et le dernier enfant de chaque boîte juste après son affichage, et recalcule alors le style de tout ce qu'ils contiennent. Étiquetés d'avance, il n'a plus rien à refaire. */
export function bouts(b) {
    if (!(b instanceof St.Widget)) return;
    const l = b.get_children().filter(e => e.visible && e instanceof St.Widget);
    l[0]?.add_style_pseudo_class('first-child'); l.at(-1)?.add_style_pseudo_class('last-child');
}
export function vide(l, h) { return new Clutter.Actor({width: l, height: h}); }

// ---- texte ----
/** Texte : t taille, p graisse, c couleur, l largeur, n chiffres de même largeur, a alignement, lignes. */
export function txt(texte, {t, p, c, l, n, a, lignes, css = '', ...props} = {}) {
    let s = css;
    if (t) s += `;font-size:${t}px`;
    if (p) s += `;font-weight:${p}`;
    if (c) s += `;color:${c}`;
    if (n) s += `;font-feature-settings:"tnum";font-family:"${T.chiffres}"`;
    const x = new St.Label({text: String(texte ?? ''), style: s && `${s.replace(/^;/, '')};`, y_align: MILIEU, ...props}), ct = x.clutter_text;
    ct.ellipsize = Pango.EllipsizeMode.END;
    if (l) x.width = l;
    if (a) ct.x_align = a;
    if (lignes) { ct.line_wrap = true; ct.line_wrap_mode = Pango.WrapMode.WORD_CHAR; 
        // tout le texte s'il tient, sinon coupé net à la dernière ligne permise
        x.borne = () => { if (!x.mapped) return; x.height = -1; ct.ellipsize = Pango.EllipsizeMode.NONE; const h = x.get_preferred_height(l ?? x.width)[1], n = Math.round(h / x.get_preferred_height(-1)[1]); if (n > lignes) { x.height = Math.floor(h * lignes / n) - 1; ct.ellipsize = Pango.EllipsizeMode.END; } };
        x.connect('notify::mapped', x.borne);
    }
    return x;
}
export function ecrit(x, t) { t = String(t ?? ''); if (x.text !== t) { x.text = t; x.borne?.(); } }

// ---- icônes au trait ----
// Peintes ici, une fois par taille et par couleur, puis partagées : ni lecteur de SVG, ni attente, ni icône qui arrive après les autres.
const contexte = () => global.stage.context.get_backend().get_cogl_context();
/** Image à poser sur la carte graphique, à partir de points déjà calculés (alpha prémultiplié). */
export function emplit(contenu, octets, l, h) { contenu.set_bytes(contexte(), octets, Cogl.PixelFormat.RGBA_8888_PRE, l, h, l * 4); return contenu; }
/** Points calculés par unité : plus qu'à l'écran, pour rester net même quand une image tombe entre deux pixels. */
export const finesse = () => Math.max(2, Math.ceil(E));
const TRAIT = 2.1, dessins = new Map();
function dessin(nom, couleur, taille) {
    const n = Math.max(1, Math.round(taille * finesse())), k = `${nom}|${couleur}|${n}`;
    let c = dessins.get(k);
    if (!c) {
        const e = n / 24, demi = TRAIT * e / 2 + .5, loin = new Float32Array(n * n).fill(1e9);
        // chaque point garde la distance au segment le plus proche : bouts et angles sont ronds d'eux-mêmes
        for (const l of LIGNES[nom] ?? []) for (let i = 0; i + 3 < l.length; i += 2) {
            const ax = l[i] * e, ay = l[i + 1] * e, bx = l[i + 2] * e - ax, by = l[i + 3] * e - ay, q = bx * bx + by * by;
            const x0 = Math.max(0, Math.floor(Math.min(ax, ax + bx) - demi)), x1 = Math.min(n - 1, Math.ceil(Math.max(ax, ax + bx) + demi)), y0 = Math.max(0, Math.floor(Math.min(ay, ay + by) - demi)), y1 = Math.min(n - 1, Math.ceil(Math.max(ay, ay + by) + demi));
            for (let y = y0; y <= y1; ++y) for (let x = x0; x <= x1; ++x) {
                const px = x + .5 - ax, py = y + .5 - ay, t = q > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / q)) : 0, dx = px - t * bx, dy = py - t * by, d = dx * dx + dy * dy;
                if (d < loin[y * n + x]) loin[y * n + x] = d;
            }
        }
        const [r, g, b] = rvb(couleur), o = new Uint8Array(n * n * 4);
        for (let i = 0; i < n * n; ++i) { const a = Math.max(0, Math.min(1, demi - Math.sqrt(loin[i]))); if (a > 0) { o[4 * i] = r * a + .5; o[4 * i + 1] = g * a + .5; o[4 * i + 2] = b * a + .5; o[4 * i + 3] = 255 * a + .5; } }
        c = emplit(St.ImageContent.new_with_preferred_size(taille, taille), new GLib.Bytes(o), n, n);
        dessins.set(k, c);
    }
    return c;
}
export function ic(nom, taille = 15, couleur = T.fg) {
    const i = new Clutter.Actor({width: taille, height: taille, y_align: MILIEU, x_align: MILIEU, content: dessin(nom, couleur, taille)});
    i.nom = nom; i.couleur = couleur; i.taille = taille;
    return i;
}
export function peint(i, nom = i.nom, couleur = i.couleur) { if (nom === i.nom && couleur === i.couleur) return; i.nom = nom; i.couleur = couleur; i.content = dessin(nom, couleur, i.taille); }

// ---- trame de points du style Encre, répétée par la carte graphique ----
let tuile = null, tuileK = '';
export function trame(props = {}) {
    if (!T.trame) return null;
    const n = Math.max(3, Math.round(5 * E)), k = `${n}|${E}|${T.trame}`; // un point tous les 5, sur un nombre entier de pixels
    if (tuileK !== k) {
        const d = new Uint8Array(n * n * 4);
        for (let y = 0; y < n; ++y) for (let x = 0; x < n; ++x) {
            const v = Math.round(255 * T.trame * Math.max(0, Math.min(1, E + .5 - Math.hypot(x + .5 - n / 2, y + .5 - n / 2))));
            d.fill(v, (y * n + x) * 4, (y * n + x) * 4 + 4); // blanc, alpha prémultiplié
        }
        tuile = St.ImageContent.new_with_preferred_size(n / E, n / E);
        emplit(tuile, new GLib.Bytes(d), n, n);
        tuileK = k;
    }
    const a = new Clutter.Actor(props);
    a.set_content(tuile); a.set_content_repeat(Clutter.ContentRepeat.BOTH); a.set_content_scaling_filters(Clutter.ScalingFilter.NEAREST, Clutter.ScalingFilter.NEAREST);
    return a;
}

// ---- gestes ----
/** Dernier endroit touché : le prochain fond s'ouvre depuis là. */
export const touche = {x: .5, y: .5};
export function note() {
    const [x, y] = global.get_pointer(), m = global.display.get_monitor_geometry(Math.max(0, global.display.get_primary_monitor()));
    touche.x = Math.max(0, Math.min(1, (x - m.x) / m.width)); touche.y = Math.max(0, Math.min(1, (y - m.y) / m.height));
}
export function bouton(classe, enfant, clic, {molette, survol, ...props} = {}) {
    const b = new St.Button({style_class: classe, child: enfant, can_focus: false, track_hover: true, button_mask: St.ButtonMask.ONE, ...props}); bouts(b);
    b.set_cursor_type(Clutter.CursorType.POINTER);
    b.connect('clicked', (_, n) => { note(); clic?.(n, b); });
    if (molette) roule(b, molette);
    if (survol) b.connect('notify::hover', () => survol(b.hover));
    return b;
}
/** Molette : appelle f(±1), et cumule les petits pas des pavés tactiles. */
export function roule(a, f) {
    let reste = 0;
    a.reactive = true;
    a.connect('scroll-event', (_, e) => {
        const d = e.get_scroll_direction();
        if (d === Clutter.ScrollDirection.UP) f(1); else if (d === Clutter.ScrollDirection.DOWN) f(-1);
        else if (d === Clutter.ScrollDirection.SMOOTH) { reste -= e.get_scroll_delta()[1]; while (Math.abs(reste) >= 1) { const s = Math.sign(reste); reste -= s; f(s); } }
        return Clutter.EVENT_STOP;
    });
}
/** Bouton rond sans fond. */
export function rond(nom, clic, {taille = 18, cote = 34} = {}) {
    const i = ic(nom, taille), b = bouton('rond', i, clic, {width: cote, height: cote, y_align: MILIEU});
    b.dit = (n, possible = true) => { peint(i, n); b.reactive = possible; b.opacity = possible ? 255 : 90; };
    return b;
}

// ---- îlots ----
export function pilule(enfants, {clic, molette, carre, active, espace} = {}) {
    const r = rang({x_align: MILIEU}, ...enfants);
    if (espace) r.style = `spacing:${espace}px`; else r.style = 'spacing:9px';
    const p = calque({x_expand: true, y_expand: true}, T.trame && !active ? new St.Bin({x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.FILL, style: 'margin:1px 0', child: trame()}) : null, r);
    const c = `pil${carre ? ' carre' : ''}${active ? ' act' : ''}${clic ? ' clq' : ''}`;
    const b = clic ? bouton(c, p, clic, {molette}) : new St.Bin({style_class: c, child: p}); bouts(b);
    b.height = 30; if (carre) b.width = 30;
    b.y_align = MILIEU;
    return b;
}

// ---- jauges ----
/** Filet de remplissage. L'intérieur est mis à l'échelle par Clutter, sans nouvelle mise en page. */
export function filet(l, h, couleur = T.ac, ms = 700) {
    const plein = new St.Widget({style: `background-color:${couleur};border-radius:${h / 2}px`, height: h, width: 0});
    const f = plan({style_class: 'creux', style: `border-radius:${h / 2}px`, width: l, height: h, y_align: MILIEU}, plein);
    let large = l, part = 0;
    f.part = (p, vite) => { part = Math.max(0, Math.min(1, p || 0)); const w = part > 0 ? Math.max(h, large * part) : 0; if (Math.abs(w - (f.vise ?? -1)) < .5) return; f.vise = w; if (vite || !f.mapped) { plein.remove_all_transitions(); plein.width = w; } else glisse(plein, {width: w}, ms); };
    f.large = w => { if (w === large) return; large = f.width = w; f.vise = -1; f.part(part, true); };
    return f;
}
export function mesure(icone, couleur) {
    const v = txt('–', {t: 12, p: 600, n: 1, y_align: MILIEU}), f = filet(44, 3, couleur);
    v.style += 'min-width:28px;';
    const m = pile({y_align: MILIEU, style: 'spacing:2px'}, rang({style: 'spacing:5px'}, ic(icone, 12, couleur), v), f);
    const large = () => { if (m.mapped) f.large(Math.max(44, Math.ceil(m.get_first_child().get_preferred_width(-1)[1]))); };
    m.connect('notify::mapped', large);
    m.dit = (t, p) => { ecrit(v, t); large(); f.part(p); };
    return m;
}
export function jauge(nom, l, couleur) {
    const v = txt('', {t: 13, n: 1, x_expand: true, x_align: Clutter.ActorAlign.END}), f = filet(l, 5, couleur);
    const g = pile({style: 'spacing:6px', width: l}, rang({}, txt(nom, {t: 13, p: 700}), v), f);
    g.dit = (t, p) => { ecrit(v, t); f.part(p); };
    return g;
}
export function glissiere(icone, l, regle, bascule) {
    const i = ic(icone, 18), t = txt('', {t: 13, p: 700, n: 1, l: 46, a: Clutter.ActorAlign.END}), s = new Slider(0);
    s.style_class = 'glissiere'; s.y_align = MILIEU; s.width = l - 18 - 46 - 28;
    s.set_cursor_type(Clutter.CursorType.POINTER);
    let muet = false, tenu = false;
    s.connect('notify::value', () => { if (!muet) regle(s.value); });
    s.connect('drag-begin', () => { tenu = true; }); s.connect('drag-end', () => { tenu = false; });
    const g = rang({height: 32, style: 'spacing:14px'}, bouton('', i, bascule, {y_align: MILIEU}), s, t);
    g.dit = (v, texte, nom) => { if (!tenu) { muet = true; s.value = v; muet = false; } ecrit(t, texte); peint(i, nom); };
    return g;
}

// ---- pochette aux coins arrondis ----
/** Lit une image dans un autre fil, la recadre en carré et arrondit ses coins : une fois, au changement de morceau. */
async function carre(chemin, taille, rayon) {
    const n = taille * finesse(), r = rayon * finesse(), flux = await new Promise((ok, ko) => Gio.File.new_for_path(chemin).read_async(GLib.PRIORITY_DEFAULT, null, (f, x) => { try { ok(f.read_finish(x)); } catch (e) { ko(e); } }));
    const lue = await new Promise((ok, ko) => GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(flux, 2 * n, 2 * n, true, null, (_, x) => { try { ok(GdkPixbuf.Pixbuf.new_from_stream_finish(x)); } catch (e) { ko(e); } }));
    const m = Math.min(lue.width, lue.height), [a, b, c] = rvb(T.sf2), fond = a << 16 | b << 8 | c;
    const p = lue.new_subpixbuf((lue.width - m) >> 1, (lue.height - m) >> 1, m, m).composite_color_simple(n, n, GdkPixbuf.InterpType.BILINEAR, 255, 8, fond, fond).add_alpha(false, 0, 0, 0), o = p.get_pixels();
    for (let y = 0; y < r; ++y) for (let x = 0; x < r; ++x) {
        const v = Math.max(0, Math.min(1, r + .5 - Math.hypot(r - x - .5, r - y - .5)));
        if (v < 1) for (const [u, w] of [[x, y], [n - 1 - x, y], [x, n - 1 - y], [n - 1 - x, n - 1 - y]]) for (let q = w * p.rowstride + 4 * u, z = q + 4; q < z; ++q) o[q] *= v;
    }
    return emplit(St.ImageContent.new_with_preferred_size(taille, taille), new GLib.Bytes(o), n, n);
}
/** Pochette du morceau ; à défaut, le fond affiché. L'ancienne reste en place tant que la nouvelle n'est pas prête. */
export function pochette(coeur, taille, rayon) {
    const image = new Clutter.Actor({width: taille, height: taille}), f = plan({width: taille, height: taille, y_align: MILIEU}, image, new St.Widget({style: `border:${T.lw}px solid ${T.ln};border-radius:${rayon}px`, width: taille, height: taille}));
    let vu = null, fini = false; f.connect('destroy', () => { fini = true; });
    f.montre = (chemin, id) => {
        const k = chemin || id; if (k === vu) return; vu = k;
        const repli = () => { image.content = coeur.images([[id, 0, 0, taille, taille]], taille, taille, rayon); };
        if (chemin) carre(chemin, taille, rayon).then(c => { if (!fini && vu === k) image.content = c; }).catch(() => { if (!fini && vu === k) repli(); }); else repli();
    };
    return f;
}

// ---- barres de musique : huit pas par seconde, et seulement quand on les voit ----
export function barres(n, h, large, espace) {
    const b = rang({height: h, y_align: MILIEU, style: `spacing:${espace}px`});
    const l = Array.from({length: n}, () => { const a = new Clutter.Actor({width: large, height: h, y_align: Clutter.ActorAlign.END, background_color: couleur(T.ac)}); a.set_pivot_point(0, 1); a.scale_y = .2; b.add_child(a); return a; });
    let joue = false, minuteur = 0, pas = 0;
    const tour = () => { ++pas; l.forEach((a, i) => { a.scale_y = .28 + .72 * Math.abs(Math.sin(pas * (.31 + i % 5 * .07) + i * 1.9) * Math.cos(pas * .13 + i)); }); return GLib.SOURCE_CONTINUE; };
    const regle = () => {
        const va = joue && b.mapped;
        if (va && !minuteur) minuteur = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 120, tour);
        else if (!va && minuteur) { GLib.source_remove(minuteur); minuteur = 0; }
        if (!joue) for (const a of l) a.scale_y = .2;
    };
    b.connect('notify::mapped', regle); b.connect('destroy', () => { joue = false; if (minuteur) GLib.source_remove(minuteur); minuteur = 0; });
    b.joue = v => { if (v !== joue) { joue = v; regle(); } };
    return b;
}
export function couleur(h, a = 1) { const [r, g, b] = rvb(h); return new Cogl.Color({red: r, green: g, blue: b, alpha: Math.round(a * 255)}); }

/** Écoute des signaux pour un panneau : tant qu'il est caché, il retient seulement ce qui sera à revoir à l'ouverture. */
export class Suivi {
    constructor() { this.l = []; this.revoir = new Set(); this.vu = false; }
    suit = (o, s, f) => { this.l.push([o, o.connect(s, () => { if (this.vu) f(); else this.revoir.add(f); })]); };
    montre(v) { this.vu = v; if (v) { const l = [...this.revoir]; this.revoir.clear(); for (const f of l) f(); } }
    fin() { for (const [o, i] of this.l.splice(0)) o.disconnect(i); this.revoir.clear(); }
}
/** Travail préparé d'avance, par tranches de moins de trois millièmes de seconde, et seulement quand rien n'est ouvert. */
export class Chauffe {
    constructor(libre) { this.libre = libre; this.id = 0; }
    lance(g, delai) {
        this.stop();
        const tour = () => {
            if (!this.libre()) return GLib.SOURCE_CONTINUE;
            const t = GLib.get_monotonic_time();
            try { do if (g.next().done) { this.id = 0; return GLib.SOURCE_REMOVE; } while (GLib.get_monotonic_time() - t < 2500); } catch (e) { logError(e, 'Bureau : préparation'); this.id = 0; return GLib.SOURCE_REMOVE; }
            return GLib.SOURCE_CONTINUE;
        };
        this.id = GLib.timeout_add(GLib.PRIORITY_LOW, delai, () => { this.id = GLib.timeout_add(GLib.PRIORITY_LOW, 24, tour); return GLib.SOURCE_REMOVE; });
    }
    stop() { if (this.id) GLib.source_remove(this.id); this.id = 0; }
}
/** Rend un acteur insensible à la souris sans toucher à son style : le mettre « inactif » ferait recalculer celui de tout ce qu'il contient. */
export function sourd(a, v = true) { Shell.util_set_hidden_from_pick(a, v); }

/** Petit minuteur unique : le relancer annule le précédent. */
export class Attente {
    constructor(f) { this.f = f; this.id = 0; }
    dans(ms) { this.stop(); this.id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { this.id = 0; this.f(); return GLib.SOURCE_REMOVE; }); }
    stop() { if (this.id) GLib.source_remove(this.id); this.id = 0; }
}
export function un(v, d = 0) { return v === undefined || v === null ? '–' : Number(v).toFixed(d).replace('.', mot(',', '.')); }
/** Pourcentage et gigaoctets, écrits comme le veut la langue. */
export const pc = v => un(v) + mot(' %', '%'), go = (v, d) => `${un(v, d)} ${mot('Go', 'GB')}`;
