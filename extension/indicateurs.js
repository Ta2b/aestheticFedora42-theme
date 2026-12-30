// Indicateurs du panneau repris dans Bureau. Ceux de l'école restent toujours visibles, en plus court ; ceux des autres extensions se replient derrière une flèche.
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {mot} from './langue.js';
import {LISSE, T, Attente, bouton, glisse, ic, peint, rang} from './pieces.js';

const A_NOUS = ['activities', 'dateMenu', 'quickSettings'], BOITES = ['_leftBox', '_centerBox', '_rightBox'];
const ECOLE = /^(Notifier|Disk-Usage)/;
const ALERTES = ['a11y', 'dwellClick', 'screenRecording', 'screenSharing']; // GNOME ne les montre que lorsqu'ils comptent : jamais repliés
const MILIEU = Clutter.ActorAlign.CENTER, VERTICAL = Clutter.Orientation.VERTICAL, HORIZONTAL = Clutter.Orientation.HORIZONTAL;

const parcourt = (a, f) => { f(a); for (const e of a.get_children()) parcourt(e, f); };
/** « login@poste.domaine » devient « poste » ; sur une barre verticale, un morceau par ligne. */
const court = (t, debout) => {
    t = t.replace(/^[^@\s]+@([^.\s]+)\S*$/, '$1').replace(/(\d)%/, mot('$1 %', '$1%'));
    return debout ? t.replace(/(\d)(?=[a-z]+\d)/g, '$1\n').replace(/h /, 'h\n') : t;
};

/** Un indicateur de l'école, raccourci le temps de l'extension, puis rendu tel quel. */
class Ecole {
    constructor(c, u) {
        this.c = c; this.textes = new Map(); this.debout = false; this.boites = [];
        c.add_style_class_name('ecole');
        parcourt(u, a => {
            if (a instanceof St.BoxLayout && !a.has_style_class_name('disk-usage-progress-bg')) this.boites.push(a);
            if (a instanceof St.Label) this.suit(a);
            if (a.has_style_class_name?.('disk-usage-progress-bg')) this.jauge = a;
        });
        if (this.jauge) { // la jauge devient une icône, qui prend la couleur de l'alerte
            this.jauge.hide(); this.i = ic('disque', 16); this.i.set({margin_right: 7}); this.jauge.get_parent().insert_child_below(this.i, this.jauge);
            [this.pct] = this.textes.keys(); this.style = this.pct?.style; if (this.pct) this.pct.style = null;
        }
        c.connectObject('destroy', () => { this.mort = true; }, this);
    }
    suit(x) {
        const t = {brut: x.text, dit: null}; this.textes.set(x, t);
        x.connectObject('notify::text', () => { if (x.text !== t.dit) { t.brut = x.text; this.ecrit(x, t); } }, 'destroy', () => this.textes.delete(x), this);
        this.ecrit(x, t);
    }
    ecrit(x, t) { t.dit = court(t.brut, this.debout); if (x.text !== t.dit) x.text = t.dit; if (x === this.pct) this.teinte(); }
    teinte() { if (!this.i) return; const n = parseInt(this.pct?.text); peint(this.i, 'disque', n >= 90 ? '#ff6b5c' : n >= 75 ? '#f2b24d' : T.fg); }
    pose(debout) {
        if (debout !== this.debout) {
            this.debout = debout;
            for (const b of this.boites) b.orientation = debout ? VERTICAL : HORIZONTAL;
            for (const [x, t] of this.textes) { this.ecrit(x, t); x.x_align = debout ? MILIEU : Clutter.ActorAlign.FILL; }
            this.i?.set({margin_right: debout ? 0 : 7, margin_bottom: debout ? 3 : 0});
            if (debout) this.c.add_style_class_name('debout'); else this.c.remove_style_class_name('debout');
        }
        this.teinte();
    }
    rend() {
        this.c.disconnectObject(this); if (this.mort) return;
        this.pose(false); this.c.remove_style_class_name('ecole');
        for (const [x, t] of this.textes) { x.disconnectObject(this); x.text = t.brut; }
        if (this.jauge) { this.i.destroy(); this.jauge.show(); if (this.pct) this.pct.style = this.style; }
    }
}

/** Les icônes des autres extensions, ramenées à la taille des nôtres. */
class Icones {
    constructor(u) { this.u = u; this.tailles = new Map(); u.connectObject('child-added', () => this.pose(), this); this.pose(); }
    pose() { parcourt(this.u, a => { if (a instanceof St.Icon && a.icon_size > 16) { this.tailles.set(a, a.icon_size); a.connectObject('destroy', () => this.tailles.delete(a), this); a.icon_size = 15; } }); }
    rend() { this.u.disconnectObject(this); for (const [a, n] of this.tailles) { a.disconnectObject(this); a.icon_size = n; } }
}

export class Indicateurs {
    constructor(b) {
        this.b = b; this.repris = []; this.ouvert = false; this.debout = false;
        this.chevron = ic('chevron', 15); this.chevron.set_pivot_point(.5, .5);
        this.fleche = bouton('fleche', this.chevron, () => this.deplie(!this.ouvert), {width: 22, height: 22, x_align: MILIEU, y_align: MILIEU, visible: false, accessible_name: mot('Autres indicateurs', 'Other indicators')});
        this.plateau = rang({x_align: MILIEU, reactive: true, track_hover: true}, this.fleche);
        this.fin = new Attente(() => this.deplie(false));
        this.plateau.connect('notify::hover', () => { if (this.plateau.hover) this.fin.stop(); else if (this.ouvert) this.fin.dans(2500); });
        this.adopte = new Attente(() => this.reprend());
        for (const x of BOITES) Main.panel[x].connectObject('child-added', () => this.adopte.dans(50), this);
        this.reprend();
    }
    reprend() {
        const {b} = this;
        for (const boite of BOITES) for (const [i, c] of Main.panel[boite].get_children().entries()) {
            const nom = Object.keys(Main.panel.statusArea).find(k => Main.panel.statusArea[k]?.container === c);
            if (!nom || A_NOUS.includes(nom)) continue;
            const u = Main.panel.statusArea[nom], ecole = ECOLE.test(nom), r = {c, u, boite, i, cache: !ecole && b.etat.caches.includes(nom), plie: !ecole && !ALERTES.includes(nom)};
            Main.panel[boite].remove_child(c); if (r.plie) this.plateau.insert_child_below(c, this.fleche); else this.plateau.add_child(c);
            if (ecole) r.ecole = new Ecole(c, u); else r.icones = new Icones(u);
            this.repris.push(r);
            c.connectObject('destroy', () => { this.repris = this.repris.filter(x => x !== r); this.adopte.dans(50); }, this);
            u.connectObject('notify::visible', () => this.montre(), this);
        }
        this.montre();
    }
    /** Une place vide ne doit pas écarter les autres, et un seul indicateur ne mérite pas de flèche. */
    montre() {
        const tiroir = this.repris.filter(r => r.plie && !r.cache && r.u.visible).length > 1;
        for (const {c, u, plie, cache} of this.repris) c.visible = !cache && u.visible && (!plie || !tiroir || this.ouvert);
        this.fleche.visible = tiroir;
        this.b.range();
    }
    deplie(v) {
        this.fin.stop();
        if (!v && this.repris.some(r => r.plie && r.u.menu?.isOpen)) return this.fin.dans(2500);
        if (v === this.ouvert) return;
        this.ouvert = v; this.montre(); this.tourne(200);
        if (v) { for (const {c, plie} of this.repris) if (plie) { c.opacity = 0; glisse(c, {opacity: 255}, 180, LISSE); } if (!this.plateau.hover) this.fin.dans(6000); }
    }
    /** La flèche montre le côté où la suite apparaît. */
    tourne(ms) { glisse(this.chevron, {rotation_angle_z: (this.debout ? 90 : 0) + (this.ouvert ? 180 : 0)}, ms, LISSE); }
    get la() { return this.repris.some(r => r.c.visible); }
    /** Dans l'îlot du haut, ou au bout de la barre du bas quand une fenêtre est agrandie. */
    pose(cible, debout, espace) {
        const {plateau} = this;
        if (plateau.get_parent() !== cible) { this.quitte(); cible.add_child(plateau); }
        plateau.orientation = debout ? VERTICAL : HORIZONTAL; plateau.style = `spacing:${espace}px`;
        this.debout = debout; this.tourne(0); peint(this.chevron, 'chevron', T.fg);
        for (const r of this.repris) r.ecole?.pose(debout);
    }
    quitte() { this.plateau.get_parent()?.remove_child(this.plateau); }
    detruit() {
        this.adopte.stop(); this.fin.stop();
        for (const x of BOITES) Main.panel[x].disconnectObject(this);
        for (const {c, u, boite, i, ecole, icones} of this.repris.splice(0)) {
            c.disconnectObject(this); u.disconnectObject(this); ecole?.rend(); icones?.rend(); c.remove_all_transitions(); c.opacity = 255; c.show();
            if (c.get_parent() === this.plateau) { this.plateau.remove_child(c); Main.panel[boite].insert_child_at_index(c, i); } // au verrouillage, GNOME a déjà repris les siens
        }
        this.quitte(); this.plateau.destroy();
    }
}
