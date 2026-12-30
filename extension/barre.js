// Barre des tâches : une bulle flottante qui devient une seule pièce, collée au bord, quand une fenêtre est agrandie.
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CALE, DOUX, LISSE, T, Attente, barres, bouton, cale, ecrit, fondu, garde, glisse, ic, pc, peint, pile, pix, plan, rang, rond, sourd, txt, un} from './pieces.js';
import {mot} from './langue.js';

const MILIEU = Clutter.ActorAlign.CENTER, FORME = [.4, .05, .15, 1], VERTICAL = Clutter.Orientation.VERTICAL, HORIZONTAL = Clutter.Orientation.HORIZONTAL;
const DEHORS = 20; // ce qui dépasse de l'écran quand la barre est pleine : les coins ronds sortent d'eux-mêmes

/** Fenêtres d'une application, sans les boîtes de dialogue. */
const fenetres = app => app.get_windows().filter(w => !w.skip_taskbar);

class Tache {
    constructor(barre, app) {
        this.barre = barre; this.app = app; const {cote} = barre;
        this.b = bouton('', this.c = plan({}), (n, b) => this.clic(n, b), {button_mask: St.ButtonMask.ONE | St.ButtonMask.TWO | St.ButtonMask.THREE, x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.FILL, survol: v => { glisse(this.f, {opacity: v ? 51 : this.alerte ? 71 : 0}, 150, LISSE); barre.apercu.survole(this, v); }});
        this.f = new St.Widget({style_class: 'survol', opacity: 0}); this.i = app.create_icon_texture(23); this.i.set_size(23, 23); this.i.set_pivot_point(.5, .5);
        this.t = new St.Widget({style: 'border-radius:1.5px', opacity: 0});
        this.c.add_child(this.f); this.c.add_child(this.i); this.c.add_child(this.t);
        this.b.connect('notify::pressed', () => glisse(this.i, {scale_x: this.b.pressed ? .88 : 1, scale_y: this.b.pressed ? .88 : 1}, 110, LISSE));
        this.a = rang({orientation: cote ? VERTICAL : HORIZONTAL, x_align: MILIEU, y_align: MILIEU}, this.sep = new St.Bin({visible: false, width: cote ? 33 : 13, height: cote ? 13 : 33, child: new St.Widget({style: `background-color:${T.fg}`, opacity: 77, width: cote ? 18 : 2, height: cote ? 2 : 18, x_align: MILIEU, y_align: MILIEU})}), this.b);
        app.connectObject('windows-changed', () => this.etat(), 'notify::state', () => this.etat(), this);
        this.taille(); this.etat();
        // l'icône arrive en rebondissant
        this.i.opacity = 0; this.i.translation_y = 6; glisse(this.i, {opacity: 255}, 200, LISSE); glisse(this.i, {translation_y: -7}, 260, LISSE, {onComplete: () => glisse(this.i, {translation_y: 0}, 220, Clutter.AnimationMode.EASE_OUT_BOUNCE)});
    }
    detruit() { this.app.disconnectObject(this); this.a.destroy(); }
    get fen() { return fenetres(this.app); }
    get ouverte() { return this.app.state !== Shell.AppState.STOPPED && this.fen.length > 0; }
    get active() { return this.fen.some(w => w.has_focus()); }
    taille() {
        const {cote, etat} = this.barre, l = cote && etat.max ? 30 : 33, h = !cote && etat.max ? 28 : 33;
        this.b.set_size(l, h); this.c.set_size(l, h); this.f.set_size(l, h); this.i.set_position((l - 23) / 2, (h - 23) / 2); this.l = l; this.h = h; this.trait();
    }
    trait() {
        const {cote, etat} = this.barre, a = this.active, m = a ? 5 : 8, {l, h} = this;
        this.t.style = `background-color:${a ? T.ac : T.fg};border-radius:1px`;
        if (cote) { this.t.set_position(etat.pos === 'right' ? l - 1.5 : -1, m); this.t.set_size(2.5, h - 2 * m); } else { this.t.set_position(m, h - 2.5); this.t.set_size(l - 2 * m, 2.5); }
        glisse(this.t, {opacity: a ? 255 : this.ouverte ? 128 : 0}, 180, LISSE);
    }
    etat() { if (this.active) this.alerte = false; if (!this.b.hover) this.f.opacity = this.alerte ? 71 : 0; this.trait(); }
    clic(n) {
        const {barre, app} = this, l = this.fen;
        if (n === 3) return barre.menuDe(this);
        barre.apercu.ferme(); barre.b.etat.ferme();
        if (n === 2 || !l.length) return barre.b.ouvre(app, n === 2);
        if (l.length > 1) { // groupe : on passe d'une fenêtre à l'autre
            const o = [...l].sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence()), i = o.findIndex(w => w.has_focus());
            return Main.activateWindow(i < 0 ? l[0] : o[(i + 1) % o.length]);
        }
        if (l[0].has_focus() && l[0].can_minimize()) l[0].minimize(); else Main.activateWindow(l[0]);
    }
}

/** Bulle attachée à une icône de la barre. */
class Bulle {
    constructor(barre, ecart) { this.barre = barre; this.ecart = ecart; this.la = false; this.a = null; }
    pose(tache, contenu, l, h) {
        const {barre} = this, {b, dock, etat} = barre, neuf = !this.a;
        if (neuf) { this.a = plan({style_class: 'bulle', reactive: true, track_hover: true, opacity: 0}); this.a.connect('notify::hover', () => this.dedans(this.a.hover)); b.racine.add_child(this.a); }
        const a = this.a; a.destroy_all_children(); a.add_child(contenu);
        const [x, y] = tache.b.get_transformed_position(), [w, k] = tache.b.get_transformed_size(), [rx, ry] = b.racine.get_transformed_position(), cx = x - rx + w / 2, cy = y - ry + k / 2, g = barre.g;
        const [ax, ay, al, ah] = cale(etat.pos === 'left' ? g[0] + g[2] + this.ecart : etat.pos === 'right' ? g[0] - l - this.ecart : Math.max(10, Math.min(b.W - l - 10, cx - l / 2)), etat.cote ? Math.max(10, Math.min(b.H - h - 10, cy - h / 2)) : g[1] - h - this.ecart, l, h);
        a.set_position(ax, ay); a.set_size(al, ah);
        a.set_pivot_point(etat.pos === 'left' ? 0 : etat.pos === 'right' ? 1 : .5, etat.cote ? .5 : 1);
        this.la = true;
        if (neuf) a.set_scale(.94, .94);
        glisse(a, {opacity: 255}, 140, LISSE); glisse(a, {scale_x: 1, scale_y: 1}, 160, DOUX);
    }
    ferme() { const {a} = this; this.la = false; this.a = null; if (!a) return; sourd(a); glisse(a, {opacity: 0, scale_x: .94, scale_y: .94}, 140, LISSE, {onComplete: () => a.destroy()}); }
}

/** Aperçu vivant des fenêtres d'une application, au survol de son icône. */
class Apercu extends Bulle {
    constructor(barre) {
        super(barre, 14);
        this.ouverture = new Attente(() => this.montre(this.vise)); this.fermeture = new Attente(() => { if (!this.a?.hover) this.ferme(); });
    }
    survole(t, oui) {
        if (oui && t.ouverte && !this.barre.etat.ouvert && !this.barre.menu.la) { this.vise = t; this.fermeture.stop(); if (this.la) { if (this.tache !== t) this.montre(t); } else this.ouverture.dans(220); } else { this.ouverture.stop(); if (oui) this.ferme(); else if (this.la) this.fermeture.dans(180); }
    }
    dedans(oui) { if (oui) this.fermeture.stop(); else this.fermeture.dans(180); }
    montre(t) {
        const l = t.fen.sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence()).slice(0, 6), n = l.length;
        if (!n) return this.ferme();
        this.tache = t;
        const {cote} = this.barre.etat, lv = n > 3 ? 168 : 216, hv = Math.round(lv * 9 / 16), H = 26 + hv;
        const vues = l.map(w => {
            const f = w.get_frame_rect(), src = w.get_compositor_private(), k = Math.min(lv / f.width, hv / f.height), cl = src ? new Clutter.Clone({source: src, reactive: false}) : null;
            const cadre = plan({style_class: 'apercu', y: 26, width: lv, height: hv, clip_to_allocation: true}), contour = new St.Widget({style_class: 'contour', y: 26, width: lv, height: hv, visible: false});
            if (cl) { // sans l'ombre que la fenêtre dessine autour d'elle
                const o = w.get_buffer_rect(); cl.set_scale(k, k);
                cl.set_position((lv - f.width * k) / 2 - (f.x - o.x) * k, (hv - f.height * k) / 2 - (f.y - o.y) * k); cadre.add_child(cl);
            }
            const v = bouton('', plan({width: lv, height: H}, txt(w.title ?? t.app.get_name(), {t: 13, p: 600, x: 2, l: lv - 30}), cadre, contour), () => { this.ferme(); Main.activateWindow(w); }, {width: lv, height: H, survol: o => { contour.visible = o; }});
            const x = rond('x', () => { w.delete(global.get_current_time()); this.ferme(); }, {taille: 13, cote: 26}); x.set_position(lv - 22, -4);
            return plan({width: lv, height: H}, v, x);
        });
        const g = rang({x: 12, y: 12, orientation: cote ? VERTICAL : HORIZONTAL, style: 'spacing:10px'}, ...vues);
        this.pose(t, g, cote ? lv + 24 : n * lv + (n - 1) * 10 + 24, cote ? n * H + (n - 1) * 10 + 24 : H + 24);
    }
    ferme() { this.ouverture.stop(); this.fermeture.stop(); this.tache = null; super.ferme(); }
}

class MenuTache extends Bulle {
    constructor(barre) { super(barre, 12); this.fin = new Attente(() => { if (!this.a?.hover) this.ferme(); }); }
    dedans(oui) { if (oui) this.fin.stop(); else this.fin.dans(900); }
    ferme() { this.fin.stop(); super.ferme(); }
    ouvre(t) {
        const {app} = t, l = t.fen, seule = l.length === 1 ? l[0] : null, fav = AppFavorites.getAppFavorites(), id = app.get_id(), epingle = fav.isFavorite(id), {b} = this.barre;
        const info = app.get_app_info(), extra = info ? info.list_actions().filter(a => a !== 'new-window').slice(0, 4).map(a => [info.get_action_name(a), 'next', true, () => app.launch_action(a, 0, -1)]) : [];
        const lignes = [
            [t.ouverte ? mot('Nouvelle fenêtre', 'New window') : mot('Ouvrir', 'Open'), 'plus', !t.ouverte || app.can_open_new_window(), () => b.ouvre(app, t.ouverte)], ...extra,
            [seule?.minimized ? mot('Rétablir', 'Restore') : mot('Réduire', 'Minimize'), 'min', !!seule, () => seule.minimized ? Main.activateWindow(seule) : seule.minimize()],
            [seule?.is_maximized() ? mot('Restaurer la taille', 'Restore size') : mot('Agrandir', 'Maximize'), 'max', !!seule && seule.can_maximize(), () => seule.is_maximized() ? seule.unmaximize() : seule.maximize()],
            [epingle ? mot('Détacher de la barre', 'Unpin from taskbar') : mot('Épingler à la barre', 'Pin to taskbar'), 'pin', !app.is_window_backed(), () => epingle ? fav.removeFavorite(id) : fav.addFavorite(id)],
            [l.length > 1 ? mot('Tout fermer', 'Close all') : mot('Fermer', 'Close'), 'x', l.length > 0, () => { for (const w of l) w.delete(global.get_current_time()); }],
        ].filter(x => x[2]);
        const c = pile({x: 8, y: 8, width: 240}, ...lignes.map(([texte, icone, , f]) => {
            const i = ic(icone); return bouton('ligne', rang({x_align: Clutter.ActorAlign.START, style: 'padding:0 12px;spacing:12px'}, i, txt(texte, {t: 13, p: 600, l: 240 - 50})), () => { this.ferme(); f(); }, {width: 240, height: 36, x_align: Clutter.ActorAlign.START, survol: v => peint(i, icone, v ? T.onf : T.fg)});
        }));
        this.pose(t, c, 256, lignes.length * 36 + 16); this.fin.dans(2500);
    }
}

export class Barre {
    constructor(b) {
        const {etat, racine, suit} = b;
        this.b = b; this.etat = etat; this.cote = etat.cote; this.taches = new Map();
        const d = this.dock = plan({reactive: true, clip_to_allocation: false}); racine.add_child(garde(d));
        this.f1 = new St.Widget({style_class: 'barre'}); this.f2 = new St.Widget({style_class: 'pleine', opacity: 0, visible: false}); d.add_child(this.f1); d.add_child(this.f2);
        const centre = a => { a.add_constraint(new Clutter.AlignConstraint({source: d, align_axis: Clutter.AlignAxis.BOTH, factor: .5})); d.add_child(a); return a; };
        this.rang = centre(rang({orientation: this.cote ? VERTICAL : HORIZONTAL, style: 'spacing:6px'}));
        this.apercu = new Apercu(this); this.menu = new MenuTache(this);
        this.bouts();

        const sys = Shell.AppSystem.get_default(), fav = AppFavorites.getAppFavorites();
        sys.connectObject('app-state-changed', () => this.liste(), 'installed-changed', () => this.liste(), this); fav.connectObject('changed', () => this.liste(), this);
        global.display.connectObject('notify::focus-window', () => { for (const t of this.taches.values()) t.etat(); this.nomme(); }, 'window-demands-attention', (_, w) => this.alerte(w), 'window-marked-urgent', (_, w) => this.alerte(w), this);
        suit(etat, 'max', c => { if (c) this.forme(); this.dock.visible = !etat.plein; });
        suit(etat, 'mode', () => { if (etat.ouvert) { this.apercu.ferme(); this.menu.ferme(); } }); suit(etat, 'panneau', () => { if (etat.ouvert) { this.apercu.ferme(); this.menu.ferme(); } });
        this.liste(true); this.forme(true); this.dock.visible = !etat.plein;
    }
    detruit() {
        for (const o of [Shell.AppSystem.get_default(), AppFavorites.getAppFavorites(), global.display]) o.disconnectObject(this);
        this.focus?.disconnectObject(this); this.apercu.ferme(); this.menu.ferme();
        for (const t of this.taches.values()) t.detruit();
        this.taches.clear();
    }
    alerte(w) { const t = this.taches.get(Shell.WindowTracker.get_default().get_window_app(w)?.get_id()); if (t && !t.active) { t.alerte = true; t.etat(); } }
    menuDe(t) { this.apercu.ferme(); this.b.etat.ferme(); this.menu.ouvre(t); }
    /** Applications épinglées, puis celles qui sont ouvertes, dans l'ordre d'arrivée. */
    liste(vite) {
        const fav = AppFavorites.getAppFavorites().getFavorites(), vus = new Set(fav.map(a => a.get_id()));
        const libres = Shell.AppSystem.get_default().get_running().filter(a => !vus.has(a.get_id()) && fenetres(a).length), l = [...fav, ...libres.sort((a, b) => ((this.taches.has(b.get_id()) ? 1 : 0) - (this.taches.has(a.get_id()) ? 1 : 0)) || 0)];
        const ids = l.map(a => a.get_id());
        for (const [id, t] of this.taches) if (!ids.includes(id)) { if (this.apercu.tache === t) this.apercu.ferme(); t.detruit(); this.taches.delete(id); }
        l.forEach((a, i) => {
            let t = this.taches.get(ids[i]);
            if (!t) { t = new Tache(this, a); this.taches.set(ids[i], t); this.rang.insert_child_at_index(t.a, i); } else { if (this.rang.get_child_at_index(i) !== t.a) this.rang.set_child_at_index(t.a, i); t.etat(); }
            t.sep.visible = i > 0 && i === fav.length;
        });
        if (!vite) this.forme();
    }
    va(n) { const t = [...this.taches.values()].sort((a, b) => this.rang.get_children().indexOf(a.a) - this.rang.get_children().indexOf(b.a))[n - 1]; t?.clic(1); }

    // ---- forme ----
    forme(vite) {
        const {W, H} = this.b, {pos, max} = this.etat, {cote} = this, ms = vite ? 0 : 550;
        for (const t of this.taches.values()) t.taille();
        const len = Math.round((cote ? this.rang.get_preferred_height(-1)[1] : this.rang.get_preferred_width(-1)[1]) + 26); // les icônes, et 13 de chaque côté
        const m = L => pix((L - len) / 2);
        const g = pos === 'left' ? max ? [0, 0, 38, H] : [13, m(H), 39, len] : pos === 'right' ? max ? [W - 38, 0, 38, H] : [W - 52, m(H), 39, len] : max ? [0, H - 32, W, 32] : [m(W), H - 52, len, 39];
        if (!max) { g[2] = pix(g[0] + g[2]) - (g[0] = pix(g[0])); g[3] = pix(g[1] + g[3]) - (g[1] = pix(g[1])); }
        const cle = `${g}|${max}`; if (cle === this.cle) return; this.cle = cle; this.g = g;
        const D = max ? DEHORS : -CALE, c = CALE, f = pos === 'left' ? [-D, -D, g[2] + D - c, g[3] + 2 * D] : pos === 'right' ? [c, -D, g[2] + D - c, g[3] + 2 * D] : [-D, c, g[2] + 2 * D, g[3] + D - c], p = ([x, y, width, height]) => ({x, y, width, height});
        glisse(this.dock, p(g), ms, FORME); glisse(this.f1, p(f), ms, FORME); glisse(this.f2, p(f), ms, FORME);
        if (max) { this.f2.show(); glisse(this.f2, {opacity: 255}, vite ? 0 : 400, LISSE); } else if (this.f2.visible) glisse(this.f2, {opacity: 0}, vite ? 0 : 400, LISSE, {onComplete: () => this.f2.hide()});
        for (const b of this.bout) fondu(b, max, vite ? 0 : max ? 300 : 70, {delay: max && !vite ? 260 : 0});
        this.b.nid(max); this.b.reserve();
    }

    // ---- l'essentiel, quand la barre du haut a disparu ----
    bouts() {
        const {etat, son, musique, reseau, notifs, suit} = this.b, {cote} = this, p = {t: 13, p: 600, n: 1};
        const tap = ({icone, large = 220, clic, molette, point, eq}) => {
            const i = icone ? ic(icone, 16) : null, t = cote ? null : txt('', p), e = eq ? barres(cote ? 4 : 5, 14, 3, 2) : null, pt = point ? this.b.point() : null;
            if (t) { t.style += `max-width:${large}px;`; t.visible = false; } if (pt) pt.set_position(9, -3); if (i && pt) { i.set_position(0, 0); }
            const c = rang({x_align: MILIEU, style: 'spacing:7px'}, e, pt ? plan({width: 16, height: 16, y_align: MILIEU}, i, pt) : i, t), b = clic || molette ? bouton('', c, clic, {molette}) : new St.Bin({child: c});
            if (cote) b.height = 22;
            b.y_align = MILIEU; b.x_align = MILIEU;
            b.dit = (texte, nom) => { if (t) { ecrit(t, texte); t.visible = !!texte; } if (nom) peint(i, nom); }; b.eq = e; b.point = pt;
            return b;
        };
        const boite = (...l) => rang({style_class: 'bout', orientation: cote ? VERTICAL : HORIZONTAL, style: `spacing:${cote ? 14 : 17}px`, opacity: 0, visible: false, x_align: MILIEU, y_align: MILIEU}, ...l);
        this.titre = cote ? null : txt('', {t: 13, p: 600, css: 'max-width:260px'});
        const g = boite(tap({icone: 'menu', clic: () => etat.bascule('launch')}), this.titre);
        const mu = tap({eq: true, clic: () => musique.lecture()}), cpu = cote ? null : tap({icone: 'cpu'}), gpu = cote ? null : tap({icone: 'gpu'}), cl = tap({icone: 'bell', point: true, clic: () => etat.bascule('hist')});
        // réseau, son et alimentation : un seul bouton, qui ouvre les réglages comme celui de GNOME
        const ir = ic('hors', 16), iv = ic('vol', 16), tv = cote ? null : txt('', p), groupe = (cote ? pile : rang)({style: `spacing:${cote ? 12 : 9}px`}, ir, iv, tv, ic('power', 16));
        const fr = new St.Widget({style_class: 'survol', opacity: 0, reactive: true, x: cote ? -7 : -9, y: cote ? -8 : -5}); // déborde du bouton, sans écarter les voisins
        for (const [c, offset] of [['WIDTH', cote ? 14 : 18], ['HEIGHT', cote ? 16 : 10]]) fr.add_constraint(new Clutter.BindConstraint({source: groupe, coordinate: Clutter.BindCoordinate[c], offset}));
        const re = bouton('', plan({}, fr, groupe), () => etat.bascule('cc'), {molette: d => son.monte(d * 4), survol: v => glisse(fr, {opacity: v ? 51 : 0}, 150, LISSE), x_align: MILIEU, y_align: MILIEU, accessible_name: mot('Réglages', 'Controls')});
        const jo = txt('', {t: cote ? 12 : 13, p: cote ? 500 : 600, style_class: 'mut', css: cote ? 'text-align:center' : ''}), hm = txt('', {t: cote ? 15 : 13, p: 700, n: 1, css: cote ? 'text-align:center' : ''});
        if (cote) for (const x of [jo, hm]) { x.clutter_text.line_wrap = false; x.clutter_text.single_line_mode = false; x.x_align = MILIEU; }
        const he = bouton('', cote ? pile({style: 'spacing:3px'}, hm, jo) : rang({style: 'spacing:9px'}, jo, hm), () => etat.bascule('dash'), {y_align: MILIEU, x_align: MILIEU});
        this.nid = new St.Bin({y_align: MILIEU, x_align: MILIEU});
        const d = boite(this.nid, mu, cpu, gpu, re, cl, he); this.bout = [g, d];
        const colle = (a, fin) => {
            for (const [axe, f] of [[Clutter.AlignAxis.X_AXIS, cote ? .5 : fin ? 1 : 0], [Clutter.AlignAxis.Y_AXIS, cote ? fin ? 1 : 0 : .5]]) a.add_constraint(new Clutter.AlignConstraint({source: this.dock, align_axis: axe, factor: f}));
            if (cote) a.translation_y = fin ? -14 : 14; else a.translation_x = fin ? -16 : 16;
            this.dock.add_child(a);
        };
        colle(g, false); colle(d, true);
        const dS = () => { cpu?.dit(pc(etat.m.cpu)); if (gpu) { gpu.visible = (etat.m.gpu ?? null) !== null; gpu.dit(pc(etat.m.gpu)); } }, dV = () => { iv.visible = son.la; peint(iv, son.icone); if (tv) { tv.visible = son.la && !son.muet; ecrit(tv, son.texte); } }, dR = () => peint(ir, reseau.icone), dM = () => { mu.visible = musique.la; mu.dit(musique.titre); mu.eq.joue(musique.joue); }, dN = () => { cl.dit('', etat.silence ? 'belloff' : 'bell'); cl.point.visible = notifs.nonLues > 0; }, dH = () => { ecrit(jo, cote ? etat.jourMois : etat.jour); ecrit(hm, cote ? etat.hm.replace(':', '\n') : etat.hm); };
        for (const [o, s, f] of [[etat, 'mesures', dS], [son, 'change', dV], [reseau, 'change', dR], [musique, 'change', dM], [notifs, 'change', dN], [etat, 'silence', dN], [etat, 'heure', dH]]) { suit(o, s, f); f(); }
        this.nomme();
    }
    nomme() {
        const w = global.display.focus_window;
        if (w !== this.focus) { this.focus?.disconnectObject(this); this.focus = w; w?.connectObject('notify::title', () => this.nomme(), 'unmanaged', () => { this.focus = null; }, this); }
        if (this.titre) ecrit(this.titre, w && w.window_type !== Meta.WindowType.DESKTOP ? w.title ?? '' : '');
    }
}
