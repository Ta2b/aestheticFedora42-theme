// Taskbar: a floating bubble that becomes a single piece, stuck to the edge, when a window is maximized.
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {tr} from './i18n.js';
import {nowPlaying} from './now-playing.js';
import {T, animate, button, cached, canvas, Delay, fade, ic, ignorePointer, num, paint, pc, pix, roundButton, row, setText, SMOOTH, SNAP, snap, SOFT, stack, txt} from './widgets.js';

const CENTER = Clutter.ActorAlign.CENTER, MORPH = [.4, .05, .15, 1], VERTICAL = Clutter.Orientation.VERTICAL, HORIZONTAL = Clutter.Orientation.HORIZONTAL;
/** Thickness once solid, on any edge: the icons keep the margins they have in the floating bubble. */
export const SOLID = 40;
const CELL = 33, ICON = 23; // clickable square of an app, and its icon
const STRIP = 16; // the "go to the desktop" button, at the very end once solid
const OUTSIDE = 20; // how far it runs off the screen when solid: the round corners leave by themselves

/** Windows of an app, without dialogs. */
const windows = app => app.get_windows().filter(w => !w.skip_taskbar);

class Task {
    constructor(taskbar, app) {
        this.taskbar = taskbar; this.app = app; const {side} = taskbar;
        this.b = button('', this.c = canvas({}), (n, b) => this.onClick(n, b), {button_mask: St.ButtonMask.ONE | St.ButtonMask.TWO | St.ButtonMask.THREE, x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.FILL, onHover: v => { animate(this.f, {opacity: v ? 51 : this.alert ? 71 : 0}, 150, SMOOTH); taskbar.preview.hovered(this, v); }});
        this.f = new St.Widget({style_class: 'hover', opacity: 0}); this.i = app.create_icon_texture(ICON); this.i.set_size(ICON, ICON); this.i.set_pivot_point(.5, .5);
        this.t = new St.Widget({style: 'border-radius:1.5px', opacity: 0});
        this.c.add_child(this.f); this.c.add_child(this.i); this.c.add_child(this.t);
        this.b.connect('notify::pressed', () => animate(this.i, {scale_x: this.b.pressed ? .88 : 1, scale_y: this.b.pressed ? .88 : 1}, 110, SMOOTH));
        this.a = row({orientation: side ? VERTICAL : HORIZONTAL, x_align: CENTER, y_align: CENTER}, this.sep = new St.Bin({visible: false, width: side ? 33 : 13, height: side ? 13 : 33, child: new St.Widget({style: `background-color:${T.fg}`, opacity: 77, width: side ? 18 : 2, height: side ? 2 : 18, x_align: CENTER, y_align: CENTER})}), this.b);
        app.connectObject('windows-changed', () => this.state(), 'notify::state', () => this.state(), this);
        for (const a of [this.b, this.c, this.f]) a.set_size(CELL, CELL);
        this.i.set_position((CELL - ICON) / 2, (CELL - ICON) / 2); this.state();
        // the icon arrives with a bounce
        this.i.opacity = 0; this.i.translation_y = 6; animate(this.i, {opacity: 255}, 200, SMOOTH); animate(this.i, {translation_y: -7}, 260, SMOOTH, {onComplete: () => animate(this.i, {translation_y: 0}, 220, Clutter.AnimationMode.EASE_OUT_BOUNCE)});
    }
    destroy() { this.destroyed = true; this.app.disconnectObject(this); this.a.destroy(); }
    get openWindows() { return windows(this.app); }
    get isRunning() { return this.app.state !== Shell.AppState.STOPPED && this.openWindows.length > 0; }
    get active() { return this.openWindows.some(w => w.has_focus()); }
    underline() {
        const {side, state} = this.taskbar, a = this.active, m = a ? 5 : 8;
        this.t.style = `background-color:${a ? T.ac : T.fg};border-radius:1px`;
        if (side) { this.t.set_position(state.pos === 'right' ? CELL - 1.5 : -1, m); this.t.set_size(2.5, CELL - 2 * m); } else { this.t.set_position(m, CELL - 2.5); this.t.set_size(CELL - 2 * m, 2.5); }
        animate(this.t, {opacity: a ? 255 : this.isRunning ? 128 : 0}, 180, SMOOTH);
    }
    state() { if (this.destroyed || this.taskbar.destroyed) return; if (this.active) this.alert = false; if (!this.b.hover) this.f.opacity = this.alert ? 71 : 0; this.underline(); }
    onClick(n) {
        const {taskbar, app} = this, l = this.openWindows;
        if (n === 3) return taskbar.menuOf(this);
        taskbar.preview.close(); taskbar.b.state.close();
        if (n === 2 || !l.length) return taskbar.b.open(app, n === 2);
        if (l.length > 1) { // group: go from one window to the next
            const o = [...l].sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence()), i = o.findIndex(w => w.has_focus());
            return Main.activateWindow(i < 0 ? l[0] : o[(i + 1) % o.length]);
        }
        if (l[0].has_focus() && l[0].can_minimize()) l[0].minimize(); else Main.activateWindow(l[0]);
    }
}

/** Bubble attached to a taskbar icon. */
class Bubble {
    constructor(taskbar, distance) { this.taskbar = taskbar; this.distance = distance; this.present = false; this.a = null; }
    put(task, content, l, h) {
        const {taskbar} = this, {b, dock, state} = taskbar, fresh = !this.a;
        if (fresh) { const f = this.a = canvas({style_class: 'bubble', reactive: true, track_hover: true, opacity: 0}); f.connect('notify::hover', () => { if (this.a === f) this.inside(f.hover); }); b.root.add_child(f); }
        const a = this.a; a.destroy_all_children(); a.add_child(content);
        const [x, y] = task.b.get_transformed_position(), [w, k] = task.b.get_transformed_size(), [rx, ry] = b.root.get_transformed_position(), cx = x - rx + w / 2, cy = y - ry + k / 2, g = taskbar.g;
        const [ax, ay, al, ah] = snap(state.pos === 'left' ? g[0] + g[2] + this.distance : state.pos === 'right' ? g[0] - l - this.distance : Math.max(10, Math.min(b.W - l - 10, cx - l / 2)), state.side ? Math.max(10, Math.min(b.H - h - 10, cy - h / 2)) : g[1] - h - this.distance, l, h);
        // next to an indicator of the top bar, it opens downwards
        const top = !dock.contains(task.b);
        if (top) { const [tx, ty] = snap(Math.max(10, Math.min(b.W - l - 18, cx - l / 2)), cy + 16 + this.distance, l, h); a.set_position(tx, ty); } else a.set_position(ax, ay);
        a.set_size(al, ah); a.set_pivot_point(top ? .5 : state.pos === 'left' ? 0 : state.pos === 'right' ? 1 : .5, top ? 0 : state.side ? .5 : 1);
        this.present = true;
        if (fresh) a.set_scale(.94, .94);
        animate(a, {opacity: 255}, 140, SMOOTH); animate(a, {scale_x: 1, scale_y: 1}, 160, SOFT);
    }
    close() { const {a} = this; this.present = false; this.a = null; if (!a) return; ignorePointer(a); animate(a, {opacity: 0, scale_x: .94, scale_y: .94}, 140, SMOOTH, {onComplete: () => a.destroy()}); }
}

/** Live preview of an app's windows, when hovering its icon. */
class Preview extends Bubble {
    constructor(taskbar) {
        super(taskbar, 14);
        this.opening = new Delay(() => this.reveal(this.target)); this.closing = new Delay(() => { if (!this.a?.hover) this.close(); });
    }
    hovered(t, on) {
        if (on && t.isRunning && !this.taskbar.state.isOpen && !this.taskbar.menu.present) { this.target = t; this.closing.stop(); if (this.present) { if (this.task !== t) this.reveal(t); } else this.opening.after(220); } else { this.opening.stop(); if (on) this.close(); else if (this.present) this.closing.after(180); }
    }
    inside(on) { if (on) this.closing.stop(); else this.closing.after(180); }
    reveal(t) {
        const l = t.openWindows.sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence()).slice(0, 6), n = l.length;
        if (!n) return this.close();
        this.task = t;
        const {side} = this.taskbar.state, lv = n > 3 ? 168 : 216, hv = Math.round(lv * 9 / 16), H = 26 + hv;
        const views = l.map(w => {
            const f = w.get_frame_rect(), src = w.get_compositor_private(), k = Math.min(lv / Math.max(1, f.width), hv / Math.max(1, f.height)), cl = src ? new Clutter.Clone({source: src, reactive: false}) : null;
            const frame = canvas({style_class: 'preview', y: 26, width: lv, height: hv, clip_to_allocation: true}), contour = new St.Widget({style_class: 'outline', y: 26, width: lv, height: hv, visible: false});
            if (cl) { // without the shadow the window draws around itself
                const o = w.get_buffer_rect(); cl.set_scale(k, k);
                cl.set_position((lv - f.width * k) / 2 - (f.x - o.x) * k, (hv - f.height * k) / 2 - (f.y - o.y) * k); frame.add_child(cl);
            }
            const v = button('', canvas({width: lv, height: H}, txt(w.title ?? t.app.get_name(), {t: 13, p: 600, x: 2, l: lv - 30}), frame, contour), () => { this.close(); Main.activateWindow(w); }, {width: lv, height: H, onHover: o => { contour.visible = o; }});
            const x = roundButton('x', () => { w.delete(global.get_current_time()); this.close(); }, {size: 13, side: 26}); x.set_position(lv - 22, -4);
            return canvas({width: lv, height: H}, v, x);
        });
        const g = row({x: 12, y: 12, orientation: side ? VERTICAL : HORIZONTAL, style: 'spacing:10px'}, ...views);
        this.put(t, g, side ? lv + 24 : n * lv + (n - 1) * 10 + 24, side ? n * H + (n - 1) * 10 + 24 : H + 24);
    }
    close() { this.opening.stop(); this.closing.stop(); this.task = null; super.close(); }
}

class TaskMenu extends Bubble {
    constructor(taskbar) { super(taskbar, 12); this.end = new Delay(() => { if (!this.a?.hover) this.close(); }); }
    /** A submenu may be smaller, and leave the pointer outside without it having moved: there is more time then. */
    inside(on) { if (on) this.end.stop(); else this.end.after(Date.now() - this.turned < 600 ? 4000 : 900); }
    close() { this.end.stop(); this.task = null; super.close(); }
    open(t) {
        const {app} = t, l = t.openWindows, only = l.length === 1 ? l[0] : null, fav = AppFavorites.getAppFavorites(), id = app.get_id(), pinned = fav.isFavorite(id), {b} = this.taskbar;
        const info = app.get_app_info(), extra = info ? info.list_actions().filter(a => a !== 'new-window').slice(0, 4).map(a => [info.get_action_name(a), 'next', true, () => app.launch_action(a, 0, -1)]) : [];
        const lines = [
            [t.isRunning ? tr('New window') : tr('Open'), 'plus', !t.isRunning || app.can_open_new_window(), () => b.open(app, t.isRunning)], ...extra,
            [only?.minimized ? tr('Restore') : tr('Minimize'), 'min', !!only, () => only.minimized ? Main.activateWindow(only) : only.minimize()],
            [only?.is_maximized() ? tr('Restore size') : tr('Maximize'), 'max', !!only && only.can_maximize(), () => only.is_maximized() ? only.unmaximize() : only.maximize()],
            [pinned ? tr('Unpin from taskbar') : tr('Pin to taskbar'), 'pin', !app.is_window_backed(), () => pinned ? fav.removeFavorite(id) : fav.addFavorite(id)],
            [l.length > 1 ? tr('Close all') : tr('Close'), 'x', l.length > 0, () => { for (const w of l) w.delete(global.get_current_time()); }],
        ].filter(x => x[2]).map(([text, icon, , run]) => ({text, icon, run}));
        this.show(t, lines);
    }
    /** Lines of {text, icon, run}. Also possible: off (cannot be clicked), line (a separator), children (gives the lines of a submenu) and turned (the icon points right). */
    show(t, lines) {
        const L = 240, tall = lines.length > 18 ? 30 : 36, START = Clutter.ActorAlign.START, wide = lines.some(x => x.icon) ? L - 50 : L - 24; let H = 0;
        const c = stack({x: 8, y: 8, width: L}, ...lines.map(({text, icon, run, off, line, children, turned}) => {
            H += line ? 11 : tall;
            if (line) return new St.Bin({width: L, height: 11, child: new St.Widget({style: `background-color:${T.fg}`, opacity: 45, width: L - 24, height: 1, x_align: CENTER, y_align: CENTER})});
            const i = icon ? ic(icon) : wide === L - 50 ? new Clutter.Actor({width: 15, height: 15}) : null; if (turned) { i.set_pivot_point(.5, .5); i.rotation_angle_z = 180; }
            const body = row({x_align: START, style: 'padding:0 12px;spacing:12px'}, i, txt(text, {t: 13, p: 600, l: wide}));
            if (off) return new St.Bin({width: L, height: tall, x_align: START, opacity: 120, child: body});
            const go = async () => { if (!children) { this.close(); return run(); } const l = await children(); if (this.task === t && l.length) { this.turned = Date.now(); this.show(t, [{text: tr('Back'), icon: 'chevron', children: () => lines}, {line: true}, ...l]); } };
            return button('line', body, go, {width: L, height: tall, x_align: START, onHover: v => icon && paint(i, icon, v ? T.onf : T.fg)});
        }));
        this.task = t; this.put(t, c, L + 16, H + 16); this.end.after(2500);
    }
}

export class Taskbar {
    constructor(b) {
        const {state, root, watch} = b;
        this.b = b; this.state = state; this.side = state.side; this.tasks = new Map();
        const d = this.dock = canvas({reactive: true, clip_to_allocation: false}); root.add_child(cached(d));
        this.f1 = new St.Widget({style_class: 'taskbar'}); this.f2 = new St.Widget({style_class: 'solid', opacity: 0, visible: false}); d.add_child(this.f1); d.add_child(this.f2);
        const centered = a => { a.add_constraint(new Clutter.AlignConstraint({source: d, align_axis: Clutter.AlignAxis.BOTH, factor: .5})); d.add_child(a); return a; };
        this.row = centered(row({orientation: this.side ? VERTICAL : HORIZONTAL, style: 'spacing:6px'}));
        this.preview = new Preview(this); this.menu = new TaskMenu(this);
        this.buildEnds(); this.buildDesk();

        const sys = Shell.AppSystem.get_default(), fav = AppFavorites.getAppFavorites();
        sys.connectObject('app-state-changed', () => this.syncTasks(), 'installed-changed', () => this.syncTasks(), this); fav.connectObject('changed', () => this.syncTasks(), this);
        global.display.connectObject('notify::focus-window', () => { for (const t of this.tasks.values()) t.state(); this.retitle(); }, 'window-demands-attention', (_, w) => this.alert(w), 'window-marked-urgent', (_, w) => this.alert(w), this);
        watch(state, 'max', c => { if (c) this.reshape(); this.dock.visible = !state.fullscreen; this.syncDesk(); });
        watch(state, 'mode', () => { if (state.isOpen) { this.preview.close(); this.menu.close(); } }); watch(state, 'panel', () => { if (state.isOpen) { this.preview.close(); this.menu.close(); } });
        this.syncTasks(true); this.reshape(true); this.dock.visible = !state.fullscreen; this.syncDesk(true);
    }
    destroy() {
        this.destroyed = true;
        for (const o of [Shell.AppSystem.get_default(), AppFavorites.getAppFavorites(), global.display]) o.disconnectObject(this);
        this.focus?.disconnectObject(this); this.preview.close(); this.menu.close();
        for (const t of this.tasks.values()) t.destroy();
        this.tasks.clear();
    }
    alert(w) { const t = this.tasks.get(Shell.WindowTracker.get_default().get_window_app(w)?.get_id()); if (t && !t.active) { t.alert = true; t.state(); } }
    menuOf(t) { this.preview.close(); this.b.state.close(); this.menu.open(t); }
    /** Pinned apps, then the ones that are open, in order of arrival. */
    syncTasks(instant) {
        const fav = AppFavorites.getAppFavorites().getFavorites(), known = new Set(fav.map(a => a.get_id()));
        const unpinned = Shell.AppSystem.get_default().get_running().filter(a => !known.has(a.get_id()) && windows(a).length), l = [...fav, ...unpinned.sort((a, b) => ((this.tasks.has(b.get_id()) ? 1 : 0) - (this.tasks.has(a.get_id()) ? 1 : 0)) || 0)];
        const ids = l.map(a => a.get_id());
        for (const [id, t] of this.tasks) if (!ids.includes(id)) { if (this.preview.task === t) this.preview.close(); t.destroy(); this.tasks.delete(id); }
        l.forEach((a, i) => {
            let t = this.tasks.get(ids[i]);
            if (!t) { t = new Task(this, a); this.tasks.set(ids[i], t); this.row.insert_child_at_index(t.a, i); } else { if (this.row.get_child_at_index(i) !== t.a) this.row.set_child_at_index(t.a, i); t.state(); }
            t.sep.visible = i > 0 && i === fav.length;
        });
        if (!instant) this.reshape();
    }
    activateNth(n) { const ch = this.row.get_children(), t = [...this.tasks.values()].sort((a, b) => ch.indexOf(a.a) - ch.indexOf(b.a))[n - 1]; t?.onClick(1); }

    // ---- shape ----
    reshape(instant) {
        if (this.destroyed) return;
        const {W, H} = this.b, {pos, max} = this.state, {side} = this, ms = instant ? 0 : 550;
        const len = Math.round((side ? this.row.get_preferred_height(-1)[1] : this.row.get_preferred_width(-1)[1]) + 26); // the icons, plus 13 on each side
        const m = L => pix((L - len) / 2);
        const g = pos === 'left' ? max ? [0, 0, SOLID, H] : [13, m(H), 39, len] : pos === 'right' ? max ? [W - SOLID, 0, SOLID, H] : [W - 52, m(H), 39, len] : max ? [0, H - SOLID, W, SOLID] : [m(W), H - 52, len, 39];
        if (!max) { g[2] = pix(g[0] + g[2]) - (g[0] = pix(g[0])); g[3] = pix(g[1] + g[3]) - (g[1] = pix(g[1])); }
        this.len = len; const key = `${g}|${max}`; if (key === this.key) return this.makeRoom(ms); this.key = key; this.g = g;
        const D = max ? OUTSIDE : -SNAP, c = SNAP, f = pos === 'left' ? [-D, -D, g[2] + D - c, g[3] + 2 * D] : pos === 'right' ? [c, -D, g[2] + D - c, g[3] + 2 * D] : [-D, c, g[2] + 2 * D, g[3] + D - c], p = ([x, y, width, height]) => ({x, y, width, height});
        animate(this.dock, p(g), ms, MORPH); animate(this.f1, p(f), ms, MORPH); animate(this.f2, p(f), ms, MORPH);
        if (max) { this.f2.show(); animate(this.f2, {opacity: 255}, instant ? 0 : 400, SMOOTH); } else if (this.f2.visible) animate(this.f2, {opacity: 0}, instant ? 0 : 400, SMOOTH, {onComplete: () => this.f2.hide()});
        for (const b of this.ends) fade(b, max, instant ? 0 : max ? 300 : 70, {delay: max && !instant ? 260 : 0});
        // once solid, only the side facing the screen has an outline: the middle of what is left is a little further out
        const out = max ? pix(T.lw / 2) * (pos === 'left' ? -1 : 1) : 0, axis = side ? 'translation_x' : 'translation_y';
        for (const a of this.ends) a[axis] = out;
        animate(this.row, {[axis]: max ? out + (pos === 'left' ? 0 : pix(.5)) : 0}, ms, MORPH); // 33 in 40 leaves half a pixel over
        this.b.slot(max); this.makeRoom(ms);
    }
    /** The apps stay in the middle of the screen, unless one end is long enough to reach them: they then move aside, by steps so that a changing number does not shake them. */
    makeRoom(ms = 250) {
        if (!this.len) return;
        const {W, H} = this.b, {side, len} = this, L = side ? H : W, d = (side ? this.ends[1].get_preferred_height(-1) : this.ends[1].get_preferred_width(-1))[1], g = side ? this.ends[0].get_preferred_height(-1)[1] + 14 : 48, c = L / 2 - len / 2 - 16; // lengths of the ends; the text on the left takes what remains
        const v = this.state.max ? pix(Math.max(Math.min(0, Math.floor((c - d - STRIP) / 8) * 8), Math.min(0, g - c))) : 0;
        if (v !== this.aside) { this.aside = v; animate(this.row, {[side ? 'translation_y' : 'translation_x']: v}, ms, MORPH); }
        const room = side ? 0 : Math.max(0, Math.floor((c + v - g - 40) / 20) * 20);
        if (room !== this.room) { this.room = room; this.playing.fit(room); if (this.title) { this.title.style = `font-size:13px;font-weight:600;max-width:${Math.min(300, room)}px;`; this.retitle(); } }
    }

    // ---- the essentials, once the top bar is gone ----
    buildEnds() {
        const {state, sound, music, network, notifs, watch} = this.b, {side} = this, p = {t: 13, p: 600, n: 1};
        const tap = ({icon, onClick, onScroll, dot}) => {
            const i = icon ? ic(icon, 16) : null, t = side ? null : txt('', p), pt = dot ? this.b.dot() : null;
            if (t) t.visible = false; if (pt) pt.set_position(9, -3); if (i && pt) { i.set_position(0, 0); }
            const c = row({x_align: CENTER, style: 'spacing:7px'}, pt ? canvas({width: 16, height: 16, y_align: CENTER}, i, pt) : i, t), b = onClick || onScroll ? button('', c, onClick, {onScroll}) : new St.Bin({child: c});
            if (side) b.height = 22;
            b.y_align = CENTER; b.x_align = CENTER;
            b.update = (text, name) => { if (t) { setText(t, text); t.visible = !!text; } if (name) paint(i, name); }; b.dot = pt;
            return b;
        };
        const box = (...l) => row({style_class: 'end', orientation: side ? VERTICAL : HORIZONTAL, style: `spacing:${side ? 14 : 17}px`, opacity: 0, visible: false, x_align: CENTER, y_align: CENTER, ...side ? {} : {height: 24}}, ...l); // an even height: in the middle of 40, nothing gets rounded up
        // on the left: what is playing, otherwise the name of the window. Never both: with a video, they say the same thing
        this.title = side ? null : txt('', {t: 13, p: 600});
        const np = this.playing = nowPlaying(this.b, {title: !side, artist: true}), line = row({style: `spacing:9px;padding:0 ${side ? 0 : 9}px`, height: side ? 22 : 24}, ...np.parts), fn = new St.Widget({style_class: 'hover', opacity: 0, x: side ? -5 : 0, y: side ? -2 : -1});
        for (const [c, offset] of [['WIDTH', side ? 10 : 0], ['HEIGHT', side ? 4 : 2]]) fn.add_constraint(new Clutter.BindConstraint({source: line, coordinate: Clutter.BindCoordinate[c], offset}));
        const mu = this.media = button('', canvas({}, fn, line), np.click, {onHover: v => { np.hovered(v); animate(fn, {opacity: v ? 51 : 0}, 150, SMOOTH); }, x_align: CENTER, y_align: CENTER, accessible_name: np.name});
        if (!side) mu.translation_x = -9; // the frame seen under the pointer overflows, the bars stay where an icon would be
        const g = box(tap({icon: 'menu', onClick: () => state.toggle('launch')}), mu, this.title);
        const cpu = side ? null : tap({icon: 'cpu'}), gpu = side ? null : tap({icon: 'gpu'}), cl = tap({icon: 'bell', dot: true, onClick: () => state.toggle('hist')});
        // network, sound and power: a single button that opens the controls, like GNOME's own
        const ir = ic('offline', 16), iv = ic('vol', 16), tv = side ? null : txt('', p), group = (side ? stack : row)({style: `spacing:${side ? 12 : 9}px`}, ir, iv, tv, ic('power', 16));
        const fr = new St.Widget({style_class: 'hover', opacity: 0, reactive: true, x: side ? -7 : -9, y: side ? -8 : -5}); // overflows the button without pushing its neighbors away
        for (const [c, offset] of [['WIDTH', side ? 14 : 18], ['HEIGHT', side ? 16 : 10]]) fr.add_constraint(new Clutter.BindConstraint({source: group, coordinate: Clutter.BindCoordinate[c], offset}));
        const re = button('', canvas({}, fr, group), () => state.toggle('cc'), {onScroll: d => sound.raise(d * 4), onHover: v => animate(fr, {opacity: v ? 51 : 0}, 150, SMOOTH), x_align: CENTER, y_align: CENTER, accessible_name: tr('Controls')});
        const jo = txt('', {t: side ? 12 : 13, p: side ? 500 : 600, n: side ? 0 : 1, style_class: 'muted', css: side ? 'text-align:center' : ''}), hm = txt('', {t: side ? 15 : 13, p: 700, n: 1, css: side ? 'text-align:center' : ''});
        if (side) for (const x of [jo, hm]) { x.clutter_text.line_wrap = false; x.clutter_text.single_line_mode = false; x.x_align = CENTER; }
        const he = button('', side ? stack({style: 'spacing:3px'}, hm, jo) : row({style: 'spacing:9px'}, jo, hm), () => state.toggle('dash'), {y_align: CENTER, x_align: CENTER});
        this.slot = new St.Bin({y_align: CENTER, x_align: CENTER});
        const d = box(this.slot, cpu, gpu, re, cl, he); this.ends = [g, d];
        const attach = (a, end) => {
            for (const [axis, f] of [[Clutter.AlignAxis.X_AXIS, side ? .5 : end ? 1 : 0], [Clutter.AlignAxis.Y_AXIS, side ? end ? 1 : 0 : .5]]) a.add_constraint(new Clutter.AlignConstraint({source: this.dock, align_axis: axis, factor: f}));
            if (side) a.translation_y = end ? -STRIP - 12 : 14; else a.translation_x = end ? -STRIP - 14 : 16;
            this.dock.add_child(a);
        };
        attach(g, false); attach(d, true);
        d.connect(side ? 'notify::height' : 'notify::width', () => { if (state.max && this.len) this.makeRoom(); });
        const dS = () => { cpu?.update(pc(state.m.cpu)); if (gpu) { gpu.visible = (state.m.gpu ?? null) !== null; gpu.update(pc(state.m.gpu)); } }, dV = () => { iv.visible = sound.present; paint(iv, sound.icon); if (tv) { tv.visible = sound.present && !sound.muted; setText(tv, sound.text); } }, dR = () => paint(ir, network.icon), dM = () => { np.sync(); if (mu.visible !== music.present) { mu.visible = music.present; if (state.max) { mu.opacity = 0; animate(mu, {opacity: 255}, 250, SMOOTH); } this.retitle(); if (side) this.makeRoom(); } }, dN = () => { cl.update('', state.silent ? 'belloff' : 'bell'); cl.dot.visible = notifs.unread > 0; }, dH = () => { setText(jo, side ? state.dayMonth : state.day); setText(hm, side ? state.hm.replace(':', '\n') : state.hm); };
        for (const [o, s, f] of [[state, 'readings', dS], [sound, 'change', dV], [network, 'change', dR], [music, 'change', dM], [notifs, 'change', dN], [state, 'silent', dN], [state, 'time', dH]]) { watch(o, s, f); f(); }
        this.retitle();
    }
    // ---- go to the desktop ----
    /** Solid, a strip that runs to the corner of the screen, like on Windows. Floating, a small bubble in the same corner: a second click in the same place brings the windows back. */
    buildDesk() {
        const {b, state} = this, {side} = this, {W, H} = b, go = () => { state.close(); b.desktop.toggle(); }, name = {accessible_name: tr('Go to the desktop')};
        const hovered = f => v => animate(f, {opacity: v ? 51 : 0}, 150, SMOOTH);
        const line = new St.Widget({style: `background-color:${T.fg}`, opacity: 77, width: side ? 18 : 2, height: side ? 2 : 18}), f = new St.Widget({style_class: 'hover', style: 'border-radius:4px', opacity: 0, width: side ? 28 : 8, height: side ? 8 : 28});
        const [l, h] = side ? [SOLID, STRIP] : [STRIP, SOLID]; line.set_position(side ? (l - 18) / 2 : 0, side ? 0 : (h - 18) / 2); f.set_position(side ? (l - 28) / 2 : 5, side ? 5 : (h - 28) / 2);
        const strip = button('', canvas({width: l, height: h}, f, line), go, {...name, onHover: hovered(f), width: l, height: h, opacity: 0, visible: false});
        for (const align_axis of [Clutter.AlignAxis.X_AXIS, Clutter.AlignAxis.Y_AXIS]) strip.add_constraint(new Clutter.AlignConstraint({source: this.dock, align_axis, factor: 1}));
        this.dock.add_child(strip); this.ends.push(strip);

        const Z = 52, left = state.pos === 'left', x = left ? 0 : W - Z, [bx, by, bl, bh] = snap(left ? 13 : W - Z, H - Z, 39, 39), g = new St.Widget({style_class: 'hover', style: 'border-radius:15px', opacity: 0, width: CELL, height: CELL});
        const bubble = new St.Widget({style_class: 'taskbar', x: bx - x, y: by - H + Z, width: bl, height: bh}); this.deskIcon = ic('desk', 17);
        g.set_position(left ? 16 : 3, 3); this.deskIcon.set_position(left ? 24 : 11, 11);
        this.corner = button('', canvas({width: Z, height: Z}, bubble, g, this.deskIcon), go, {...name, onHover: hovered(g), x, y: H - Z, width: Z, height: Z, opacity: 0, visible: false});
        b.root.add_child(cached(this.corner));
    }
    /** The corner bubble only shows up when there is something to set aside or to bring back; colored, it means windows are waiting. */
    syncDesk(instant) {
        const {state, b} = this, on = !state.max && !state.fullscreen && b.desktop.useful;
        paint(this.deskIcon, 'desk', b.desktop.waiting.length && !b.desktop.windows.length ? T.ac : T.fg);
        if (on === this.deskOn) return; this.deskOn = on; fade(this.corner, on, instant ? 0 : on ? 300 : 120, {delay: on && !instant ? 200 : 0});
    }

    retitle() {
        const w = global.display.focus_window;
        if (w !== this.focus) { this.focus?.disconnectObject(this); this.focus = w; w?.connectObject('notify::title', () => this.retitle(), 'unmanaged', () => { this.focus = null; }, this); }
        if (this.title) { setText(this.title, w && w.window_type !== Meta.WindowType.DESKTOP ? w.title ?? '' : ''); this.title.visible = !this.media.visible && this.room > 60; }
    }
}
