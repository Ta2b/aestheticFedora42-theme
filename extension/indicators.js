// Panel indicators brought into this desktop, after the apps running in the background. The school's own always stay visible, in a shorter form; those of other extensions fold behind an arrow.
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {tr} from './i18n.js';
import {Tray} from './tray.js';
import {T, animate, button, Delay, ic, paint, row, SMOOTH} from './widgets.js';

const OURS = ['activities', 'dateMenu', 'quickSettings'], BOXES = ['_leftBox', '_centerBox', '_rightBox'];
const SCHOOL = /^(Notifier|Disk-Usage)/;
const ALERTS = ['a11y', 'dwellClick', 'screenRecording', 'screenSharing']; // GNOME only shows them when they matter: never folded
const CENTER = Clutter.ActorAlign.CENTER, VERTICAL = Clutter.Orientation.VERTICAL, HORIZONTAL = Clutter.Orientation.HORIZONTAL;

const walk = (a, f) => { f(a); for (const e of a.get_children()) walk(e, f); };
/** "login@host.domain" becomes "host"; on a vertical bar, one piece per line. */
const shorten = (t, upright) => {
    t = t.replace(/^[^@\s]+@([^.\s]+)\S*$/, '$1').replace(/(\d)%/, tr('$1%'));
    return upright ? t.replace(/(\d)(?=[a-z]+\d)/g, '$1\n').replace(/h /, 'h\n') : t;
};

/** A school indicator, shortened while the extension is on, then given back as it was. */
class School {
    constructor(c, u) {
        this.c = c; this.texts = new Map(); this.upright = false; this.boxes = [];
        c.add_style_class_name('school');
        walk(u, a => {
            if (a instanceof St.BoxLayout && !a.has_style_class_name('disk-usage-progress-bg')) this.boxes.push(a);
            if (a instanceof St.Label) this.watch(a);
            if (a.has_style_class_name?.('disk-usage-progress-bg')) this.gauge = a;
        });
        if (this.gauge) { // the gauge becomes an icon that takes the color of the alert
            this.gauge.hide(); this.i = ic('drive', 16); this.i.set({margin_right: 7}); this.gauge.get_parent().insert_child_below(this.i, this.gauge);
            [this.pct] = this.texts.keys(); this.style = this.pct?.style; if (this.pct) this.pct.style = null;
        }
        c.connectObject('destroy', () => { this.dead = true; }, this);
    }
    watch(x) {
        const t = {raw: x.text, shown: null}; this.texts.set(x, t);
        x.connectObject('notify::text', () => { if (x.text !== t.shown) { t.raw = x.text; this.write(x, t); } }, 'destroy', () => this.texts.delete(x), this);
        this.write(x, t);
    }
    write(x, t) { t.shown = shorten(t.raw, this.upright); if (x.text !== t.shown) x.text = t.shown; if (x === this.pct) this.tint(); }
    tint() { if (!this.i) return; const n = parseInt(this.pct?.text); paint(this.i, 'drive', n >= 90 ? '#ff6b5c' : n >= 75 ? '#f2b24d' : T.fg); }
    put(upright) {
        if (upright !== this.upright) {
            this.upright = upright;
            for (const b of this.boxes) b.orientation = upright ? VERTICAL : HORIZONTAL;
            for (const [x, t] of this.texts) { this.write(x, t); x.x_align = upright ? CENTER : Clutter.ActorAlign.FILL; }
            this.i?.set({margin_right: upright ? 0 : 7, margin_bottom: upright ? 3 : 0});
            if (upright) this.c.add_style_class_name('upright'); else this.c.remove_style_class_name('upright');
        }
        this.tint();
    }
    restore() {
        this.c.disconnectObject(this); if (this.dead) return;
        this.put(false); this.c.remove_style_class_name('school');
        for (const [x, t] of this.texts) { x.disconnectObject(this); x.text = t.raw; }
        if (this.gauge) { this.i.destroy(); this.gauge.show(); if (this.pct) this.pct.style = this.style; }
    }
}

/** The icons of other extensions, brought to the size of ours. */
class Icons {
    constructor(u) { this.u = u; this.sizes = new Map(); u.connectObject('child-added', () => this.put(), this); this.put(); }
    put() { walk(this.u, a => { if (a instanceof St.Icon && a.icon_size > 16) { this.sizes.set(a, a.icon_size); a.connectObject('destroy', () => this.sizes.delete(a), this); a.icon_size = 15; } }); }
    restore() { this.u.disconnectObject(this); for (const [a, n] of this.sizes) { a.disconnectObject(this); a.icon_size = n; } }
}

export class Indicators {
    constructor(b) {
        this.b = b; this.adopted = []; this.isOpen = false; this.upright = false;
        this.chevron = ic('chevron', 15); this.chevron.set_pivot_point(.5, .5);
        this.arrow = button('arrow', this.chevron, () => this.unfold(!this.isOpen), {width: 22, height: 22, x_align: CENTER, y_align: CENTER, visible: false, accessible_name: tr('Other indicators')});
        this.apps = new Tray(() => this.b.arrange(), (item, lines) => {
            const {menu, preview} = b.taskbar; if (menu.present && menu.task === item) return menu.close();
            preview.close(); b.state.close(); menu.show(item, lines);
        });
        this.tray = row({x_align: CENTER, reactive: true, track_hover: true}, this.apps.a, this.arrow);
        this.foldDelay = new Delay(() => this.unfold(false));
        this.tray.connect('notify::hover', () => { if (this.tray.hover) this.foldDelay.stop(); else if (this.isOpen) this.foldDelay.after(2500); });
        this.adopt = new Delay(() => this.takeOver());
        for (const x of BOXES) Main.panel[x].connectObject('child-added', () => this.adopt.after(50), this);
        this.takeOver();
    }
    takeOver() {
        const {b} = this;
        for (const box of BOXES) for (const [i, c] of Main.panel[box].get_children().entries()) {
            const name = Object.keys(Main.panel.statusArea).find(k => Main.panel.statusArea[k]?.container === c);
            if (!name || OURS.includes(name)) continue;
            const u = Main.panel.statusArea[name], school = SCHOOL.test(name), r = {c, u, box, i, hidden: !school && b.state.hidden.includes(name), folded: !school && !ALERTS.includes(name)};
            Main.panel[box].remove_child(c); if (r.folded) this.tray.insert_child_below(c, this.arrow); else this.tray.add_child(c);
            if (school) r.school = new School(c, u); else r.icons = new Icons(u);
            this.adopted.push(r);
            c.connectObject('destroy', () => { this.adopted = this.adopted.filter(x => x !== r); this.adopt.after(50); }, this);
            u.connectObject('notify::visible', () => this.reveal(), this);
        }
        this.reveal();
    }
    /** An empty slot must not push the others apart, and a single indicator does not deserve an arrow. */
    reveal() {
        const drawer = this.adopted.filter(r => r.folded && !r.hidden && r.u.visible).length > 1;
        for (const {c, u, folded, hidden} of this.adopted) c.visible = !hidden && u.visible && (!folded || !drawer || this.isOpen);
        this.arrow.visible = drawer;
        this.b.arrange();
    }
    unfold(v) {
        this.foldDelay.stop();
        if (!v && this.adopted.some(r => r.folded && r.u.menu?.isOpen)) return this.foldDelay.after(2500);
        if (v === this.isOpen) return;
        this.isOpen = v; this.reveal(); this.turn(200);
        if (v) { for (const {c, folded} of this.adopted) if (folded) { c.opacity = 0; animate(c, {opacity: 255}, 180, SMOOTH); } if (!this.tray.hover) this.foldDelay.after(6000); }
    }
    /** The arrow points to where the rest appears. */
    turn(ms) { animate(this.chevron, {rotation_angle_z: (this.upright ? 90 : 0) + (this.isOpen ? 180 : 0)}, ms, SMOOTH); }
    get present() { return this.apps.a.visible || this.adopted.some(r => r.c.visible); }
    /** In the top island, or at the end of the taskbar when a window is maximized. */
    put(target, upright, spacing) {
        const {tray} = this;
        if (tray.get_parent() !== target) { this.leave(); target.add_child(tray); }
        tray.height = upright ? -1 : 24; // even, like what is around it: each one lands right in the middle
        tray.orientation = this.apps.a.orientation = upright ? VERTICAL : HORIZONTAL; tray.style = `spacing:${spacing}px`;
        this.upright = upright; this.turn(0); paint(this.chevron, 'chevron', T.fg);
        for (const r of this.adopted) r.school?.put(upright);
    }
    leave() { this.tray.get_parent()?.remove_child(this.tray); }
    destroy() {
        this.adopt.stop(); this.foldDelay.stop();
        for (const x of BOXES) Main.panel[x].disconnectObject(this);
        for (const {c, u, box, i, school, icons} of this.adopted.splice(0)) {
            c.disconnectObject(this); u.disconnectObject(this); school?.restore(); icons?.restore(); c.remove_all_transitions(); c.opacity = 255; c.show();
            if (c.get_parent() === this.tray) { this.tray.remove_child(c); Main.panel[box].insert_child_at_index(c, i); } // on lock, GNOME has already taken its own back
        }
        this.leave(); this.apps.destroy(); this.tray.destroy();
    }
}
