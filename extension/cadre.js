// Cadre de l'écran, encoche, îlots et volets. Le cadre est fait de bandes et de coins peints une seule fois, puis seulement déplacés.
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import System from 'system';

import {mot} from './langue.js';
import {Lanceur} from './lanceur.js';
import {PALETTES, rvb} from './palettes.js';
import {CALE, DOUX, E, LISSE, LW, RESSORT, T, Suivi, barres, bouton, cale, couleur, dessus, ecrit, filet, fondu, garde, glisse, go, ic, mesure, pc, peint, pile, pilule, pix, plan, rang, roule, sourd, trame, txt, un} from './pieces.js';
import {centre, historique, tableau} from './volets.js';

const R = 16, A = 14, SORTIE = 32; // marge et rayon du cadre, congé de l'encoche, trait, recul quand une fenêtre est agrandie
const MILIEU = Clutter.ActorAlign.CENTER, MS = 462, PI = Math.PI;
const TAILLES = {idle: [270, 38], vol: [440, 64], notif: [480, 98], dash: [940, 250], launch: [780, 400]};
const VOLETS = {cc: centre, hist: historique};

function dessine(l, h, f) {
    const d = new St.DrawingArea({width: l, height: h});
    d.connect('repaint', () => { const c = d.get_context(); f(c); c.$dispose(); });
    return d;
}
function encre(c, h, a = 1) { const [r, g, b] = rvb(h); c.setSourceRGBA(r / 255, g / 255, b / 255, a); }

export class Cadre {
    constructor(b) {
        this.b = b;
        this.f = pix(6) + LW / 2; // milieu du trait du cadre
        this.prets = {}; this.chantiers = {}; // panneaux construits une fois, puis seulement montrés et cachés
        this.bords(); this.ilots(); this.encoche(); this.volet = null;
        const {etat} = b;
        b.suit(etat, 'mode', () => this.suitMode()); b.suit(etat, 'panneau', () => this.ouvreVolet()); b.suit(etat, 'max', c => { if (c) this.suitMax(); else this.montre(); });
        this.suitMax(true); this.suitMode(true); this.ouvreVolet(true);
    }

    // ---- cadre ----
    bords() {
        const {racine, W, H} = this.b, F = this.f, z = dessus(F + R), sf = couleur(T.sf), ln = couleur(T.ln), noir = a => couleur('#000000', a);
        // [épaisseur depuis le bord, couleur] : fond, trait, puis une ombre en deux pas
        const pas = [[0, F - LW / 2, sf], [F - LW / 2, LW, ln], [F + LW / 2, 2.5, noir(.24)], [F + LW / 2 + 2.5, 2.5, noir(.1)]], ep = F + LW / 2 + 5;
        const bande = (x, y, l, h, vertical, fin) => {
            const p = plan({x, y, width: l, height: h});
            for (const [d, e, c] of pas) { const o = fin ? ep - d - e : d; p.add_child(new Clutter.Actor(vertical ? {x: o, width: e, height: h, background_color: c} : {y: o, width: l, height: e, background_color: c})); }
            racine.add_child(p); return p;
        };
        const coin = (x, y, k) => {
            const d = dessine(z, z, c => {
                c.translate(k === 1 || k === 2 ? z : 0, k >= 2 ? z : 0); c.rotate(k * PI / 2);
                const hors = o => { c.moveTo(0, 0); c.lineTo(z, 0); c.lineTo(z, F + o); c.arcNegative(z, z, z - F - o, -PI / 2, -PI); c.lineTo(0, z); c.closePath(); };
                hors(LW / 2 + 5); c.setSourceRGBA(0, 0, 0, .1); c.fill(); hors(LW / 2 + 2.5); c.setSourceRGBA(0, 0, 0, .16); c.fill();
                hors(0); encre(c, T.sf); c.fill();
                c.arcNegative(z, z, z - F, -PI / 2, -PI); encre(c, T.ln); c.setLineWidth(LW); c.stroke();
            });
            d.set_position(x, y); racine.add_child(d); return d;
        };
        this.pieces = [
            [bande(z, 0, W - 2 * z, ep, false, false), 0, -1], [bande(z, H - ep, W - 2 * z, ep, false, true), 0, 1], [bande(0, z, ep, H - 2 * z, true, false), -1, 0], [bande(W - ep, z, ep, H - 2 * z, true, true), 1, 0],
            [coin(0, 0, 0), -1, -1], [coin(W - z, 0, 1), 1, -1], [coin(W - z, H - z, 2), 1, 1], [coin(0, H - z, 3), -1, 1],
        ];
    }

    // ---- îlots ----
    ilots() {
        const {racine, W, etat, son, musique, reseau, notifs, suit} = this.b, p = {t: 13, p: 600};
        const cpu = mesure('cpu', T.c[0]), gpu = mesure('gpu', T.c[1]), ram = mesure('ram', T.c[2]), vram = mesure('gpu', T.c[3]), te = txt('–', {...p, n: 1});
        const g = this.gauche = rang({x: 18, y: 13, style: 'spacing:6px'}, pilule([ic('menu', 15, T.onf)], {carre: true, active: true, clic: () => etat.bascule('launch')}), pilule([cpu, gpu, ram, vram], {espace: 16}), this.temp = pilule([ic('temp'), te]));
        const dS = () => {
            const m = etat.m, a = v => (v ?? null) !== null;
            cpu.dit(pc(m.cpu), m.cpu / 100); ram.dit(go(m.ram, 1), m.ram / m.ramMax);
            gpu.visible = a(m.gpu); if (gpu.visible) gpu.dit(pc(m.gpu), m.gpu / 100);
            vram.visible = a(m.vram); if (vram.visible) vram.dit(go(m.vram, 1), m.vram / m.vramMax);
            this.temp.visible = a(m.temp); ecrit(te, `${un(m.temp)}°`);
        };
        suit(etat, 'mesures', dS); dS();

        const eq = barres(6, 14, 3, 2), ti = txt('', {...p}), pm = pilule([eq, ti], {clic: () => etat.bascule('dash')}); ti.style += 'max-width:200px;';
        const ir = ic(reseau.icone), iv = ic(son.icone), tv = txt('', {...p, n: 1}), son_ = pilule([ir, iv, tv, ic('power')], {clic: () => etat.bascule('cc'), molette: d => son.monte(d * 4)});
        const ib = ic('bell'), point = this.b.point(), cl = pilule([plan({width: 15, height: 15, y_align: MILIEU}, ib, point)], {carre: true, clic: () => etat.bascule('hist')});
        point.set_position(8, -3);
        this.nid = pilule([]); // les indicateurs de l'école et des autres extensions
        const d = this.droite = rang({y: 13, style: 'spacing:6px'}, pm, this.nid, son_, cl);
        const dM = () => { pm.visible = musique.la; ecrit(ti, musique.titre); eq.joue(musique.joue); }, dV = () => { peint(ir, reseau.icone); peint(iv, son.icone); tv.visible = son.la && !son.muet; ecrit(tv, son.texte); }, dN = () => { peint(ib, etat.silence ? 'belloff' : 'bell'); point.visible = notifs.nonLues > 0; };
        suit(musique, 'change', dM); suit(son, 'change', dV); suit(reseau, 'change', dV); suit(notifs, 'change', dN); suit(etat, 'silence', dN); dM(); dV(); dN();
        d.add_constraint(new Clutter.AlignConstraint({source: racine, align_axis: Clutter.AlignAxis.X_AXIS, factor: 1}));
        d.translation_x = -18;
        racine.add_child(garde(g)); racine.add_child(garde(d));
        this.voile = new Clutter.Actor({width: W, height: this.b.H, reactive: true, visible: false});
        this.voile.connect('button-press-event', () => { etat.ici(); etat.ferme(); return Clutter.EVENT_STOP; });
        racine.add_child(this.voile);
    }

    // ---- encoche ----
    encoche() {
        const {racine, etat, son, lumiere, notifs, suit} = this.b, F = this.f, [l, h] = this.taille('idle'), impair = LW / 2 - Math.floor(LW * E / 2 + 1e-4) / E, bord = LW / 2 - impair - CALE;
        const e = this.e = plan({width: l, height: h, reactive: true});
        e.add_constraint(new Clutter.AlignConstraint({source: racine, align_axis: Clutter.AlignAxis.X_AXIS, factor: .5}));
        const lie = (a, c, offset = 0) => a.add_constraint(new Clutter.BindConstraint({source: e, coordinate: c, offset})), B = Clutter.BindCoordinate;
        const corps = this.corps = new St.Widget({style_class: 'corps petit', x: -bord, y: -SORTIE}); lie(corps, B.WIDTH, 2 * bord); lie(corps, B.HEIGHT, SORTIE + bord);
        const dedans = this.dedans = plan({clip_to_allocation: true}); lie(dedans, B.WIDTH); lie(dedans, B.HEIGHT);
        const tr = trame({x: 6}); if (tr) { lie(tr, B.WIDTH, -12); lie(tr, B.HEIGHT, -6); dedans.add_child(tr); }
        e.add_child(corps); e.add_child(dedans); racine.add_child(garde(e));

        // congés : ils prolongent le cadre et suivent les bords de l'encoche
        const conge = droite => {
            const n = dessus(A + LW + 1), a = A + impair, d = dessine(n, dessus(F + A), c => {
                if (droite) { c.translate(n, 0); c.scale(-1, 1); }
                const hors = o => { c.moveTo(0, 0); c.lineTo(n, 0); c.lineTo(n, F + A); c.lineTo(a - o, F + A); c.arcNegative(a - A, F + A, A - o, 0, -PI / 2); c.lineTo(0, F + o); c.closePath(); };
                hors(LW / 2 + 2.5); c.setSourceRGBA(0, 0, 0, .16); c.fill();
                hors(0); encre(c, T.sf); c.fill();
                c.arcNegative(a - A, F + A, A, 0, -PI / 2); c.lineTo(0, F); encre(c, T.ln); c.setLineWidth(LW); c.stroke();
            });
            // le trait du congé tombe exactement sur celui du flanc
            if (droite) { d.add_constraint(new Clutter.AlignConstraint({source: e, align_axis: Clutter.AlignAxis.X_AXIS, factor: 1})); d.translation_x = A; } else d.x = -A;
            e.add_child(d); this.pieces.push([d, 0, -1]);
        };
        conge(false); conge(true);

        this.vues = {};
        const vue = (nom, contenu, l, h) => { const v = plan({width: l, height: h, opacity: 0, visible: false}, contenu); v.add_constraint(new Clutter.AlignConstraint({source: dedans, align_axis: Clutter.AlignAxis.X_AXIS, factor: .5})); dedans.add_child(v); return this.vues[nom] = v; };

        const hm = txt(etat.hm, {t: 17, p: 700, n: 1}), jo = txt(etat.jour, {t: 13, style_class: 'mut'});
        suit(etat, 'heure', () => { ecrit(hm, etat.hm); ecrit(jo, etat.jour); });
        vue('idle', bouton('', rang({x_align: MILIEU, style: 'spacing:12px'}, hm, jo), () => etat.bascule('dash'), {width: l, height: h, molette: d => son.monte(d * 4)}), l, h);

        // volume, luminosité, et les autres annonces du système
        const i = ic('vol', 20), ig = new St.Icon({icon_size: 20, y_align: MILIEU, visible: false}), f = filet(272, 8, T.ac, 120), t = txt('', {t: 16, p: 700, n: 1, l: 48, a: Clutter.ActorAlign.END}), dit = txt('', {t: 14, p: 600, l: 272, visible: false});
        const v = vue('vol', rang({x: 32, height: 64, style: 'spacing:18px'}, i, ig, f, dit, t), 440, 64); v.reactive = true; roule(v, d => son.monte(d * 4));
        const dV = () => {
            const o = etat.avis.osd;
            if (etat.mode === 'lum') { peint(i, 'sun'); ecrit(t, pc(lumiere.v * 100)); f.part(lumiere.v); } else if (etat.mode === 'osd' && o) { if (o.nom) peint(i, o.nom); else ig.gicon = o.gicon; ecrit(dit, o.texte); ecrit(t, o.part === null ? '' : pc(o.part * 100)); f.part(o.part ?? 0); } else if (etat.mode === 'vol') { peint(i, son.icone); ecrit(t, son.texte); f.part(son.muet ? 0 : son.vol / 100); } else return;
            i.visible = !(ig.visible = etat.mode === 'osd' && !o?.nom); f.visible = !(dit.visible = etat.mode === 'osd' && o?.part === null);
        };
        suit(son, 'change', dV); suit(lumiere, 'change', dV); this.dV = dV;

        const puce = new St.Bin({style_class: 'puce', x: 32, y: 26, width: 46, height: 46}), n1 = txt('', {t: 16, p: 700, l: 270}), n2 = txt('', {t: 13, l: 270, style_class: 'mut'});
        const col = pile({x: 94, height: 98, style: 'spacing:3px'}, n1, n2), mt = txt(mot('maintenant', 'now'), {t: 12, a: Clutter.ActorAlign.END, l: 70, style_class: 'mut', x: 480 - 32 - 70, y: 28});
        n1.y_expand = n2.y_expand = true; n1.y_align = Clutter.ActorAlign.END; n2.y_align = Clutter.ActorAlign.START;
        vue('notif', bouton('', plan({width: 480, height: 98}, puce, col, mt), () => { const {n} = etat.avis; etat.encoche('idle'); if (n) notifs.active(n); }, {width: 480, height: 98, x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.FILL}), 480, 98);
        this.dN = () => { const a = etat.avis; ecrit(n1, a.titre); ecrit(n2, a.texte); puce.style_class = a.gicon ? 'puce appli' : 'puce'; puce.child?.destroy(); puce.child = a.gicon ? new St.Icon({gicon: a.gicon, icon_size: 30, fallback_icon_name: 'dialog-information'}) : ic(a.icone ?? 'bell', 24, T.onf); };
    }
    /** Taille de l'encoche, puis fondu entre les vues. */
    suitMode(vite) {
        const {etat} = this.b, m = etat.mode, nom = m === 'lum' || m === 'osd' ? 'vol' : m;
        if (nom === 'vol') this.dV(); if (nom === 'notif') this.dN();
        for (const k of ['dash', 'launch']) if (k !== m) this.prets[k]?.suivi.montre(false);
        if (m === 'dash' || m === 'launch') {
            const v = this.pret(m), neuf = !v.suivi.vu; v.suivi.montre(true); sourd(v, false);
            if (m === 'launch' && neuf) { this.lanceur.ouvre(); v.height = this.lanceur.haut; this.lanceur.prend(); }
        }
        for (const k of ['dash', 'launch']) if (k !== m && this.vues[k]) sourd(this.vues[k]);
        for (const [k, v] of Object.entries(this.vues)) if (k === nom && !(etat.max && m === 'idle')) fondu(v, true, vite ? 0 : 170, {delay: vite ? 0 : 60}); else fondu(v, false, vite ? 0 : 170);
        this.montre();
        if (m !== 'idle') this.corps.style_class = 'corps';
        const [l, h] = this.taille(nom), range = etat.max && m === 'idle';
        glisse(this.e, {width: l, height: h, translation_y: range ? -h - 26 : 0}, vite ? 0 : MS, RESSORT, {onComplete: () => { if (etat.mode === 'idle') this.corps.style_class = 'corps petit'; this.cache(); }});
    }
    /** Taille d'une vue, avec des bords qui tombent sur des points entiers. */
    taille(nom) { const {W} = this.b, [l, h] = nom === 'launch' ? [780, this.lanceur.haut] : TAILLES[nom]; return [W - 2 * pix((W - l) / 2), pix(h)]; }
    hauteur(h) { h = pix(h); if (this.b.etat.mode === 'launch' && this.vues.launch) { this.vues.launch.height = h; glisse(this.e, {height: h}, MS, RESSORT); } }

    // ---- panneaux gardés prêts ----
    /** Construit un panneau, caché. Les pauses laissent passer les images du bureau quand on s'y prend d'avance. */
    *construit(nom) {
        const s = new Suivi(); let v;
        if (VOLETS[nom]) {
            const t = trame({x: 10, y: 10});
            v = plan({style_class: 'volet', width: 372, reactive: true, opacity: 0, visible: false, clip_to_allocation: true, offscreen_redirect: Clutter.OffscreenRedirect.AUTOMATIC_FOR_OPACITY | Clutter.OffscreenRedirect.ON_IDLE}, t);
            v.nom = nom; v.trame = t; v.suivi = s; this.enTravaux = s;
            v.c = yield* VOLETS[nom](this.b, s.suit); v.c.set_position(20, 20); v.add_child(v.c);
            this.b.racine.add_child(v);
        } else {
            const c = nom === 'dash' ? tableau(this.b, s.suit) : (this.lanceur = new Lanceur(this.b, h => this.hauteur(h))).acteur, [width, height] = TAILLES[nom];
            v = this.vues[nom] = plan({width, height, opacity: 0, visible: false, reactive: true}, c); v.suivi = s;
            v.add_constraint(new Clutter.AlignConstraint({source: this.dedans, align_axis: Clutter.AlignAxis.X_AXIS, factor: .5})); this.dedans.add_child(v);
            if (nom === 'launch') this.lanceur.ouvre();
        }
        this.prets[nom] = v; delete this.chantiers[nom];
    }
    pret(nom) { if (!this.prets[nom]) { const g = this.chantiers[nom] ??= this.construit(nom); while (!g.next().done); } return this.prets[nom]; }
    /** Tout ce qui peut s'ouvrir, construit et mis en forme avant qu'on le demande. */
    *prepare() {
        for (const nom of ['cc', 'launch', 'dash', 'hist']) {
            while (!this.prets[nom]) { (this.chantiers[nom] ??= this.construit(nom)).next(); yield; }
            const reste = [this.prets[nom]]; let n = 0;
            while (reste.length) { const a = reste.shift(); if (a instanceof St.Widget) { a.ensure_style(); if (++n % 4 === 0) yield; } reste.push(...a.get_children()); }
            yield; (this.prets[nom].c ?? this.prets[nom]).get_preferred_height(-1); yield;
        }
        yield* this.lanceur.icones();
        // les polices des autres styles, pour en changer sans attendre
        for (const {police, chiffres} of Object.values(PALETTES)) for (const f of new Set([police, chiffres])) { const t = txt('Aé0 %', {t: 13, css: `font-family:"${f}"`, visible: false}); this.b.racine.add_child(t); t.ensure_style(); t.get_preferred_width(-1); t.destroy(); yield; }
        System.gc(); // GNOME ferait ce ménage un peu plus tard, peut-être au milieu d'une animation
    }

    // ---- fenêtre agrandie ----
    suitMax(vite) {
        const {etat} = this.b, m = etat.max, ms = vite ? 0 : MS;
        this.montre();
        for (const [a, x, y] of this.pieces) { const v = {}; if (x) v.translation_x = m ? x * SORTIE : 0; if (y) v.translation_y = m ? y * SORTIE : 0; glisse(a, v, ms, RESSORT); }
        for (const a of [this.gauche, this.droite]) { sourd(a, m); a.show(); glisse(a, {translation_y: m ? -64 : 0, opacity: m ? 0 : 255}, vite ? 0 : 550, [.25, .9, .25, 1], {onComplete: () => { a.visible = !etat.max; }}); }
        if (!vite) this.suitMode();
    }
    /** Plus rien à montrer : tout disparaît, et un jeu en plein écran va droit à la dalle. */
    cache() { const {etat} = this.b, rien = etat.max && etat.mode === 'idle'; if (rien) { this.e.hide(); for (const [a] of this.pieces) a.hide(); } }
    montre() { this.e.show(); for (const [a] of this.pieces) a.show(); }

    // ---- volets : sous les îlots, ou au-dessus de la barre quand une fenêtre est agrandie ----
    ouvreVolet(vite) {
        const {etat, racine} = this.b, nom = etat.panneau, avant = this.volet;
        this.voile.visible = etat.ouvert;
        if (avant && avant.nom !== nom) { this.volet = this.ajuste = null; sourd(avant); glisse(avant, {opacity: 0, scale_x: .95, scale_y: .95}, vite ? 0 : 140, LISSE, {onComplete: () => { avant.hide(); avant.suivi.montre(false); }}); }
        if (!nom || avant?.nom === nom) return;
        const v = this.volet = this.pret(nom), {c, trame: t} = v, neuf = !v.visible;
        v.suivi.montre(true); c.ouvre?.(); sourd(v, false); racine.set_child_above_sibling(v, null);
        this.ajuste = () => {
            const {W, H} = this.b, h = Math.min((c.cale?.(H - 150) ?? c.get_preferred_height(332)[1]) + 40, H - 110), {max, pos} = etat;
            const [x, y, l, k] = cale(max ? pos === 'left' ? 46 : W - 372 - (pos === 'right' ? 46 : 8) : W - 372 - (pos === 'right' ? 63 : 18), max ? H - h - (etat.cote ? 8 : 40) : 54, 372, h);
            v.set_position(x, y); v.set_size(l, k); t?.set_size(372 - 20, h - 20);
            v.set_pivot_point(1, max ? 1 : 0);
        };
        v.show(); // visible d'abord : ses espacements ne sont connus qu'à ce moment
        this.ajuste();
        if (vite) { v.remove_all_transitions(); v.opacity = 255; v.set_scale(1, 1); return; }
        if (neuf) v.set_scale(.95, .95);
        glisse(v, {opacity: 255}, 140, LISSE); glisse(v, {scale_x: 1, scale_y: 1}, 190, DOUX);
    }
    detruit() { for (const v of Object.values(this.prets)) v.suivi.fin(); this.enTravaux?.fin(); }
}
