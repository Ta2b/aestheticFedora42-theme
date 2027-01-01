// Screen frame, notch, islands and panels. The frame is made of strips and corners painted only once, then simply moved.
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import System from 'system';

import {tr} from './i18n.js';
import {Launcher} from './launcher.js';
import {nowPlaying} from './now-playing.js';
import {PALETTES, rgb} from './palettes.js';
import {controls, dashboard, history} from './panels.js';
import {SOLID} from './taskbar.js';
import {T, animate, button, cached, canvas, color, dots, E, fade, go, ic, ignorePointer, LW, meter, num, onWheel, paint, pc, pill, pix, roundUp, row, setText, SMOOTH, SNAP, snap, SOFT, SPRING, stack, track, txt, Watcher} from './widgets.js';

const R = 16, A = 14, RETREAT = 32; // frame radius, notch fillet, and how far things retreat when a window is maximized
const CENTER = Clutter.ActorAlign.CENTER, MS = 462, PI = Math.PI;
const SIZES = {idle: [270, 38], vol: [440, 64], notif: [480, 98], dash: [940, 250], launch: [780, 400]};
const PANELS = {cc: controls, hist: history};

function draw(l, h, f) {
    const d = new St.DrawingArea({width: l, height: h});
    d.connect('repaint', () => { const c = d.get_context(); f(c); c.$dispose(); });
    return d;
}
function ink(c, h, a = 1) { const [r, g, b] = rgb(h); c.setSourceRGBA(r / 255, g / 255, b / 255, a); }

export class Frame {
    constructor(b) {
        this.b = b;
        this.f = pix(6) + LW / 2; // middle of the frame's stroke
        this.ready = {}; this.building = {}; this.watchers = new Set(); // panels built once, then only shown and hidden
        this.edges(); this.islands(); this.notch(); this.pane = null;
        const {state} = b;
        b.watch(state, 'mode', () => this.followMode()); b.watch(state, 'panel', () => this.openPanel()); b.watch(state, 'max', c => { if (c) this.followMax(); else this.reveal(); });
        this.followMax(true); this.followMode(true); this.openPanel(true);
    }

    // ---- frame ----
    edges() {
        const {root, W, H} = this.b, F = this.f, z = roundUp(F + R), sf = color(T.sf), ln = color(T.ln), black = a => color('#000000', a);
        // [distance from the edge, thickness, color]: background, stroke, then a shadow in two steps
        const step = [[0, F - LW / 2, sf], [F - LW / 2, LW, ln], [F + LW / 2, 2.5, black(.24)], [F + LW / 2 + 2.5, 2.5, black(.1)]], ep = F + LW / 2 + 5;
        const strip = (x, y, l, h, vertical, end) => {
            const p = canvas({x, y, width: l, height: h});
            for (const [d, e, c] of step) { const o = end ? ep - d - e : d; p.add_child(new Clutter.Actor(vertical ? {x: o, width: e, height: h, background_color: c} : {y: o, width: l, height: e, background_color: c})); }
            root.add_child(p); return p;
        };
        const corner = (x, y, k) => {
            const d = draw(z, z, c => {
                c.translate(k === 1 || k === 2 ? z : 0, k >= 2 ? z : 0); c.rotate(k * PI / 2);
                const outside = o => { c.moveTo(0, 0); c.lineTo(z, 0); c.lineTo(z, F + o); c.arcNegative(z, z, z - F - o, -PI / 2, -PI); c.lineTo(0, z); c.closePath(); };
                outside(LW / 2 + 5); c.setSourceRGBA(0, 0, 0, .1); c.fill(); outside(LW / 2 + 2.5); c.setSourceRGBA(0, 0, 0, .16); c.fill();
                outside(0); ink(c, T.sf); c.fill();
                c.arcNegative(z, z, z - F, -PI / 2, -PI); ink(c, T.ln); c.setLineWidth(LW); c.stroke();
            });
            d.set_position(x, y); root.add_child(d); return d;
        };
        this.pieces = [
            [strip(z, 0, W - 2 * z, ep, false, false), 0, -1], [strip(z, H - ep, W - 2 * z, ep, false, true), 0, 1], [strip(0, z, ep, H - 2 * z, true, false), -1, 0], [strip(W - ep, z, ep, H - 2 * z, true, true), 1, 0],
            [corner(0, 0, 0), -1, -1], [corner(W - z, 0, 1), 1, -1], [corner(W - z, H - z, 2), 1, 1], [corner(0, H - z, 3), -1, 1],
        ];
    }

    // ---- islands ----
    islands() {
        const {root, W, state, sound, music, network, notifs, watch} = this.b, p = {t: 13, p: 600};
        const cpu = meter('cpu', T.c[0]), gpu = meter('gpu', T.c[1]), ram = meter('ram', T.c[2]), vram = meter('gpu', T.c[3]), te = txt('–', {...p, n: 1});
        const np = nowPlaying(this.b), pm = pill(np.parts, {onClick: np.click, onHover: np.hovered, accessible_name: np.name}); np.fit(Math.min(200, W / 10));
        const g = this.left = row({x: 18, y: 13, style: 'spacing:6px'}, pill([ic('menu', 15, T.onf)], {square: true, active: true, onClick: () => state.toggle('launch')}), pill([cpu, gpu, ram, vram], {spacing: 16}), this.temp = pill([ic('temp'), te]), pm);
        const dS = () => {
            const m = state.m, a = v => (v ?? null) !== null;
            cpu.update(pc(m.cpu), m.cpu / 100); ram.update(go(m.ram, 1), m.ram / m.ramMax);
            gpu.visible = a(m.gpu); if (gpu.visible) gpu.update(pc(m.gpu), m.gpu / 100);
            vram.visible = a(m.vram); if (vram.visible) vram.update(go(m.vram, 1), m.vram / m.vramMax);
            this.temp.visible = a(m.temp); setText(te, `${num(m.temp)}°`);
        };
        watch(state, 'readings', dS); dS();

        const ir = ic(network.icon), iv = ic(sound.icon), tv = txt('', {...p, n: 1}), soundPill = pill([ir, iv, tv, ic('power')], {onClick: () => state.toggle('cc'), onScroll: d => sound.raise(d * 4)});
        const ib = ic('bell'), dot = this.b.dot(), cl = pill([canvas({width: 15, height: 15, y_align: CENTER}, ib, dot)], {square: true, onClick: () => state.toggle('hist')});
        dot.set_position(8, -3);
        this.slot = pill([]); // indicators of the school and of other extensions
        const d = this.right = row({y: 13, style: 'spacing:6px'}, this.slot, soundPill, cl);
        const dM = () => { pm.visible = music.present; np.sync(); }, dV = () => { paint(ir, network.icon); paint(iv, sound.icon); tv.visible = sound.present && !sound.muted; setText(tv, sound.text); }, dN = () => { paint(ib, state.silent ? 'belloff' : 'bell'); dot.visible = notifs.unread > 0; };
        watch(music, 'change', dM); watch(sound, 'change', dV); watch(network, 'change', dV); watch(notifs, 'change', dN); watch(state, 'silent', dN); dM(); dV(); dN();
        d.add_constraint(new Clutter.AlignConstraint({source: root, align_axis: Clutter.AlignAxis.X_AXIS, factor: 1}));
        d.translation_x = -18;
        root.add_child(cached(g)); root.add_child(cached(d));
        this.veil = new Clutter.Actor({width: W, height: this.b.H, reactive: true, visible: false});
        this.veil.connect('button-press-event', () => { state.touchHere(); state.close(); return Clutter.EVENT_STOP; });
        root.add_child(this.veil);
    }

    // ---- notch ----
    notch() {
        const {root, state, sound, brightness, notifs, watch} = this.b, F = this.f, [l, h] = this.sizeOf('idle'), odd = LW / 2 - Math.floor(LW * E / 2 + 1e-4) / E, edge = LW / 2 - odd - SNAP;
        const e = this.e = canvas({width: l, height: h, reactive: true});
        e.add_constraint(new Clutter.AlignConstraint({source: root, align_axis: Clutter.AlignAxis.X_AXIS, factor: .5}));
        const bind = (a, c, offset = 0) => a.add_constraint(new Clutter.BindConstraint({source: e, coordinate: c, offset})), B = Clutter.BindCoordinate;
        const body = this.body = new St.Widget({style_class: 'body small', x: -edge, y: -RETREAT}); bind(body, B.WIDTH, 2 * edge); bind(body, B.HEIGHT, RETREAT + edge);
        const inside = this.inside = canvas({clip_to_allocation: true}); bind(inside, B.WIDTH); bind(inside, B.HEIGHT);
        const pattern = dots({x: 6}); if (pattern) { bind(pattern, B.WIDTH, -12); bind(pattern, B.HEIGHT, -6); inside.add_child(pattern); }
        e.add_child(body); e.add_child(inside); root.add_child(cached(e));

        // fillets: they extend the frame and follow the edges of the notch
        const fillet = right => {
            const n = roundUp(A + LW + 1), a = A + odd, d = draw(n, roundUp(F + A), c => {
                if (right) { c.translate(n, 0); c.scale(-1, 1); }
                const outside = o => { c.moveTo(0, 0); c.lineTo(n, 0); c.lineTo(n, F + A); c.lineTo(a - o, F + A); c.arcNegative(a - A, F + A, A - o, 0, -PI / 2); c.lineTo(0, F + o); c.closePath(); };
                outside(LW / 2 + 2.5); c.setSourceRGBA(0, 0, 0, .16); c.fill();
                outside(0); ink(c, T.sf); c.fill();
                c.arcNegative(a - A, F + A, A, 0, -PI / 2); c.lineTo(0, F); ink(c, T.ln); c.setLineWidth(LW); c.stroke();
            });
            // the stroke of the fillet falls exactly on the stroke of the side
            if (right) { d.add_constraint(new Clutter.AlignConstraint({source: e, align_axis: Clutter.AlignAxis.X_AXIS, factor: 1})); d.translation_x = A; } else d.x = -A;
            e.add_child(d); this.pieces.push([d, 0, -1]);
        };
        fillet(false); fillet(true);

        this.views = {};
        const view = (id, content, l, h) => { const v = canvas({width: l, height: h, opacity: 0, visible: false}, content); v.add_constraint(new Clutter.AlignConstraint({source: inside, align_axis: Clutter.AlignAxis.X_AXIS, factor: .5})); inside.add_child(v); return this.views[id] = v; };

        const hm = txt(state.hm, {t: 17, p: 700, n: 1}), jo = txt(state.day, {t: 13, style_class: 'muted'});
        watch(state, 'time', () => { setText(hm, state.hm); setText(jo, state.day); });
        view('idle', button('', row({x_align: CENTER, style: 'spacing:12px'}, hm, jo), () => state.toggle('dash'), {width: l, height: h, onScroll: d => sound.raise(d * 4)}), l, h);

        // volume, brightness, and the other system messages
        const i = ic('vol', 20), ig = new St.Icon({icon_size: 20, y_align: CENTER, visible: false}), f = track(272, 8, T.ac, 120), t = txt('', {t: 16, p: 700, n: 1, l: 48, a: Clutter.ActorAlign.END}), message = txt('', {t: 14, p: 600, l: 272, visible: false});
        const v = view('vol', row({x: 32, height: 64, style: 'spacing:18px'}, i, ig, f, message, t), 440, 64); v.reactive = true; onWheel(v, d => sound.raise(d * 4));
        const dV = () => {
            const o = state.notice.osd;
            if (state.mode === 'lum') { paint(i, 'sun'); setText(t, pc(brightness.v * 100)); f.part(brightness.v); } else if (state.mode === 'osd' && o) { if (o.name) paint(i, o.name); else ig.gicon = o.gicon; setText(message, o.text); setText(t, o.part === null ? '' : pc(o.part * 100)); f.part(o.part ?? 0); } else if (state.mode === 'vol') { paint(i, sound.icon); setText(t, sound.text); f.part(sound.muted ? 0 : sound.vol / 100); } else return;
            i.visible = !(ig.visible = state.mode === 'osd' && !o?.name); f.visible = !(message.visible = state.mode === 'osd' && o?.part === null);
        };
        watch(sound, 'change', dV); watch(brightness, 'change', dV); this.dV = dV;

        const chip = new St.Bin({style_class: 'chip', x: 32, y: 26, width: 46, height: 46}), n1 = txt('', {t: 16, p: 700, l: 270}), n2 = txt('', {t: 13, l: 270, style_class: 'muted'});
        const col = stack({x: 94, height: 98, style: 'spacing:3px'}, n1, n2), mt = txt(tr('now'), {t: 12, a: Clutter.ActorAlign.END, l: 70, style_class: 'muted', x: 480 - 32 - 70, y: 28});
        n1.y_expand = n2.y_expand = true; n1.y_align = Clutter.ActorAlign.END; n2.y_align = Clutter.ActorAlign.START;
        view('notif', button('', canvas({width: 480, height: 98}, chip, col, mt), () => { const {n} = state.notice; state.notch('idle'); if (n) notifs.activate(n); }, {width: 480, height: 98, x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.FILL}), 480, 98);
        this.dN = () => { const a = state.notice; setText(n1, a.title); setText(n2, a.text); chip.style_class = a.gicon ? 'chip app' : 'chip'; chip.child?.destroy(); chip.child = a.gicon ? new St.Icon({gicon: a.gicon, icon_size: 30, fallback_icon_name: 'dialog-information'}) : ic(a.icon ?? 'bell', 24, T.onf); };
    }
    /** Size of the notch, then cross-fade between views. */
    followMode(instant) {
        const {state} = this.b, m = state.mode, id = m === 'lum' || m === 'osd' ? 'vol' : m;
        if (id === 'vol') this.dV(); if (id === 'notif') this.dN();
        for (const k of ['dash', 'launch']) if (k !== m) this.ready[k]?.watcher.reveal(false);
        if (m === 'dash' || m === 'launch') {
            const v = this.getReady(m), fresh = !v.watcher.seen; v.watcher.reveal(true); ignorePointer(v, false);
            if (m === 'launch' && fresh) { this.launcher.open(); v.height = this.launcher.fullHeight; this.launcher.takeFocus(); }
        }
        for (const k of ['dash', 'launch']) if (k !== m && this.views[k]) ignorePointer(this.views[k]);
        for (const [k, v] of Object.entries(this.views)) if (k === id && !(state.max && m === 'idle')) fade(v, true, instant ? 0 : 170, {delay: instant ? 0 : 60}); else fade(v, false, instant ? 0 : 170);
        this.reveal();
        if (m !== 'idle') this.body.style_class = 'body';
        const [l, h] = this.sizeOf(id), tucked = state.max && m === 'idle';
        animate(this.e, {width: l, height: h, translation_y: tucked ? -h - 26 : 0}, instant ? 0 : MS, SPRING, {onComplete: () => { if (state.mode === 'idle') this.body.style_class = 'body small'; this.conceal(); }});
    }
    /** Size of a view, with edges that fall on whole points. */
    sizeOf(id) { const {W} = this.b, [l, h] = id === 'launch' ? [780, this.launcher.fullHeight] : SIZES[id]; return [W - 2 * pix((W - l) / 2), pix(h)]; }
    onHeight(h) { h = pix(h); if (this.b.state.mode === 'launch' && this.views.launch) { this.views.launch.height = h; animate(this.e, {height: h}, MS, SPRING); } }

    // ---- panels kept ready ----
    /** Builds a panel, hidden. The pauses let the desktop's frames through when it is done ahead of time. */
    *build(id) {
        const s = new Watcher(); this.watchers.add(s); let v;
        if (PANELS[id]) {
            const t = dots({x: 10, y: 10});
            v = canvas({style_class: 'panel', width: 372, reactive: true, opacity: 0, visible: false, clip_to_allocation: true, offscreen_redirect: Clutter.OffscreenRedirect.AUTOMATIC_FOR_OPACITY | Clutter.OffscreenRedirect.ON_IDLE}, t);
            v.id = id; v.dots = t; v.watcher = s;
            v.c = yield* PANELS[id](this.b, s.watch); v.c.set_position(20, 20); v.add_child(v.c);
            this.b.root.add_child(v);
        } else {
            const c = id === 'dash' ? dashboard(this.b, s.watch) : (this.launcher = new Launcher(this.b, h => this.onHeight(h))).actor, [width, height] = SIZES[id];
            v = this.views[id] = canvas({width, height, opacity: 0, visible: false, reactive: true}, c); v.watcher = s;
            v.add_constraint(new Clutter.AlignConstraint({source: this.inside, align_axis: Clutter.AlignAxis.X_AXIS, factor: .5})); this.inside.add_child(v);
            if (id === 'launch') this.launcher.open();
        }
        this.ready[id] = v; delete this.building[id];
    }
    getReady(id) { if (!this.ready[id]) { const g = this.building[id] ??= this.build(id); while (!g.next().done); } return this.ready[id]; }
    /** Everything that can open, built and laid out before anyone asks for it. */
    *prepare() {
        for (const id of ['cc', 'launch', 'dash', 'hist']) {
            while (!this.ready[id]) { (this.building[id] ??= this.build(id)).next(); yield; }
            const rest = [this.ready[id]]; let n = 0;
            while (rest.length) { const a = rest.shift(); if (a instanceof St.Widget) { a.ensure_style(); if (++n % 4 === 0) yield; } rest.push(...a.get_children()); }
            yield; (this.ready[id].c ?? this.ready[id]).get_preferred_height(-1); yield;
        }
        yield* this.launcher.icons();
        // fonts of the other styles, to switch without waiting
        for (const {font, digits} of Object.values(PALETTES)) for (const f of new Set([font, digits])) { const t = txt('Aé0 %', {t: 13, css: `font-family:"${f}"`, visible: false}); this.b.root.add_child(t); t.ensure_style(); t.get_preferred_width(-1); t.destroy(); yield; }
        System.gc(); // GNOME would do this clean-up a little later, maybe in the middle of an animation
    }

    // ---- maximized window ----
    followMax(instant) {
        const {state} = this.b, m = state.max, ms = instant ? 0 : MS;
        this.reveal();
        for (const [a, x, y] of this.pieces) { const v = {}; if (x) v.translation_x = m ? x * RETREAT : 0; if (y) v.translation_y = m ? y * RETREAT : 0; animate(a, v, ms, SPRING); }
        for (const a of [this.left, this.right]) { ignorePointer(a, m); a.show(); animate(a, {translation_y: m ? -64 : 0, opacity: m ? 0 : 255}, instant ? 0 : 550, [.25, .9, .25, 1], {onComplete: () => { a.visible = !state.max; }}); }
        if (!instant) this.followMode();
    }
    /** Nothing left to show: everything goes away, and a full-screen game goes straight to the display. */
    conceal() { const {state} = this.b, nothing = state.max && state.mode === 'idle'; if (nothing) { this.e.hide(); for (const [a] of this.pieces) a.hide(); } }
    reveal() { this.e.show(); for (const [a] of this.pieces) a.show(); }

    // ---- panels: below the islands, or above the taskbar when a window is maximized ----
    openPanel(instant) {
        const {state, root} = this.b, id = state.panel, before = this.pane;
        this.veil.visible = state.isOpen;
        if (before && before.id !== id) { this.pane = this.adjust = null; ignorePointer(before); animate(before, {opacity: 0, scale_x: .95, scale_y: .95}, instant ? 0 : 140, SMOOTH, {onComplete: () => { before.hide(); before.watcher.reveal(false); }}); }
        if (!id || before?.id === id) return;
        const v = this.pane = this.getReady(id), {c, dots: t} = v, fresh = !v.visible;
        v.watcher.reveal(true); c.open?.(); ignorePointer(v, false); root.set_child_above_sibling(v, null);
        this.adjust = () => {
            const {W, H} = this.b, h = Math.min((c.fit?.(H - 150) ?? c.get_preferred_height(332)[1]) + 40, H - 110), {max, pos} = state;
            const [x, y, l, k] = snap(max ? pos === 'left' ? SOLID + 8 : W - 372 - (pos === 'right' ? SOLID + 8 : 8) : W - 372 - (pos === 'right' ? 63 : 18), max ? H - h - (state.side ? 8 : SOLID + 8) : 54, 372, h);
            v.set_position(x, y); v.set_size(l, k); t?.set_size(372 - 20, h - 20);
            v.set_pivot_point(max && pos === 'left' ? 0 : 1, max ? 1 : 0);
        };
        v.show(); // visible first: its spacing is only known at that point
        this.adjust();
        if (instant) { v.remove_all_transitions(); v.opacity = 255; v.set_scale(1, 1); return; }
        if (fresh) v.set_scale(.95, .95);
        animate(v, {opacity: 255}, 140, SMOOTH); animate(v, {scale_x: 1, scale_y: 1}, 190, SOFT);
    }
    destroy() { for (const w of this.watchers) w.end(); this.watchers.clear(); }
}
