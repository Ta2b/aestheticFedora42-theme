// Small pieces of the interface: texts, line icons, buttons, gauges. All motion is left to Clutter.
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

import {FR, tr} from './i18n.js';
import {LINES} from './icons.js';
import {PALETTES, rgb} from './palettes.js';

export const SOFT = Clutter.AnimationMode.EASE_OUT_CUBIC;
export const SMOOTH = Clutter.AnimationMode.EASE_OUT_QUAD;
export const SPRING = Clutter.AnimationMode.EASE_OUT_EXPO; // over 462 ms, this is exactly 1 − e^(−15 t)
const CENTER = Clutter.ActorAlign.CENTER;

/** Palette of the current style. */
export let T = PALETTES.ink;
export function setPalette(style) { T = PALETTES[style]; }

// ---- screen grid: at 125 %, a stroke of 2 covers 2.5 pixels; everything is aligned so that it covers 3 everywhere ----
export let E = 1, LW = 2, SNAP = 0;
export function setScale(s) { E = s; LW = Math.round(2 * s) / s; SNAP = Number.isInteger(2 * s) ? 0 : .25 / s; }
export const pix = v => Math.round(v * E) / E;
export const roundUp = v => Math.ceil(v * E - 1e-4) / E;
/** Places a bordered box right on the grid. */
export function snap(x, y, l, h) { const a = pix(x) + SNAP, b = pix(y) + SNAP; return [a, b, pix(x + l) - SNAP - a, pix(y + h) - SNAP - b]; }

// ---- motion ----
/** Animates properties, with a Bézier curve [x1, y1, x2, y2] if needed. */
export function animate(a, props, ms, mode = SOFT, plus = {}) {
    const curve = Array.isArray(mode) ? mode : null;
    a.ease({...props, ...plus, duration: ms, mode: curve ? Clutter.AnimationMode.LINEAR : mode});
    if (curve) {
        const p = (x, y) => new Graphene.Point({x, y});
        for (const n in props) a.get_transition(n.replaceAll('_', '-'))?.set_cubic_bezier_progress(p(curve[0], curve[1]), p(curve[2], curve[3]));
    }
}
/** Fades in or out; once hidden, the actor costs nothing. */
export function fade(a, on, ms, plus = {}) {
    if (on) { a.show(); animate(a, {opacity: 255}, ms, SMOOTH, plus); } else if (a.visible) animate(a, {opacity: 0}, ms, SMOOTH, {...plus, onComplete: () => a.hide()});
}

/** When still, a part of the interface is just an image already painted: the wallpaper moves behind it without redrawing it. */
export function cached(a) { a.set_offscreen_redirect(Clutter.OffscreenRedirect.ON_IDLE); return a; }

// ---- boxes ----
export function row(props = {}, ...children) { return fill(new St.BoxLayout({y_align: CENTER, ...props}), children); }
export function stack(props = {}, ...children) { return fill(new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, ...props}), children); }
/** Free placement. When no styling is asked for, a plain actor is enough: GNOME has no style to look up and no background to paint. */
export function canvas(props = {}, ...children) { return fill(new (STYLED.some(k => k in props) ? St.Widget : Clutter.Actor)({layout_manager: new Clutter.FixedLayout(), ...props}), children); }
const STYLED = ['style_class', 'style', 'track_hover', 'can_focus', 'accessible_name'];
export function overlay(props = {}, ...children) { return fill(new St.Widget({layout_manager: new Clutter.BinLayout(), ...props}), children); }
function fill(b, children) { for (const e of children) if (e) b.add_child(e); markEnds(b); return b; }
/** GNOME tags the first and last child of each box right after showing it, and then restyles everything they contain. Tagged ahead of time, it has nothing left to redo. */
export function markEnds(b) {
    if (!(b instanceof St.Widget)) return;
    const l = b.get_children().filter(e => e.visible && e instanceof St.Widget);
    l[0]?.add_style_pseudo_class('first-child'); l.at(-1)?.add_style_pseudo_class('last-child');
}
export function gap(l, h) { return new Clutter.Actor({width: l, height: h}); }

// ---- text ----
/** Text: t size, p weight, c color, l width, n digits of equal width, a alignment, lines. */
export function txt(text, {t, p, c, l, n, a, lines, css = '', ...props} = {}) {
    let s = css;
    if (t) s += `;font-size:${t}px`;
    if (p) s += `;font-weight:${p}`;
    if (c) s += `;color:${c}`;
    if (n) s += `;font-feature-settings:"tnum";font-family:"${T.digits}"`;
    const x = new St.Label({text: String(text ?? ''), style: s && `${s.replace(/^;/, '')};`, y_align: CENTER, ...props}), ct = x.clutter_text;
    ct.ellipsize = Pango.EllipsizeMode.END;
    if (l) x.width = l;
    if (a) ct.x_align = a;
    if (lines) { ct.line_wrap = true; ct.line_wrap_mode = Pango.WrapMode.WORD_CHAR; 
        // the whole text if it fits, otherwise cut right at the last line allowed
        x.clampLines = () => { if (!x.mapped) return; x.height = -1; ct.ellipsize = Pango.EllipsizeMode.NONE; const h = x.get_preferred_height(l ?? x.width)[1], n = Math.round(h / x.get_preferred_height(-1)[1]); if (n > lines) { x.height = Math.floor(h * lines / n) - 1; ct.ellipsize = Pango.EllipsizeMode.END; } };
        x.connect('notify::mapped', x.clampLines);
    }
    return x;
}
export function setText(x, t) { t = String(t ?? ''); if (x.text !== t) { x.text = t; x.clampLines?.(); } }

// ---- line icons ----
// Painted here, once per size and per color, then shared: no SVG reader, no waiting, no icon showing up after the others.
const context = () => global.stage.context.get_backend().get_cogl_context();
/** Image to upload to the graphics card, from points already computed (premultiplied alpha). */
export function upload(content, bytes, l, h, format = Cogl.PixelFormat.RGBA_8888_PRE) { content.set_bytes(context(), bytes, format, l, h, l * 4); return content; }
/** Points computed per unit: more than on screen, to stay sharp even when an image falls between two pixels. */
export const density = () => Math.max(2, Math.ceil(E));
const STROKE = 2.1, drawings = new Map();
function drawing(glyph, color, size) {
    const n = Math.max(1, Math.round(size * density())), k = `${glyph}|${color}|${n}`;
    let c = drawings.get(k);
    if (!c) {
        const e = n / 24, half = STROKE * e / 2 + .5, far = new Float32Array(n * n).fill(1e9);
        // each point keeps its distance to the nearest segment: ends and corners come out round by themselves
        for (const l of LINES[glyph] ?? []) for (let i = 0; i + 3 < l.length; i += 2) {
            const ax = l[i] * e, ay = l[i + 1] * e, bx = l[i + 2] * e - ax, by = l[i + 3] * e - ay, q = bx * bx + by * by;
            const x0 = Math.max(0, Math.floor(Math.min(ax, ax + bx) - half)), x1 = Math.min(n - 1, Math.ceil(Math.max(ax, ax + bx) + half)), y0 = Math.max(0, Math.floor(Math.min(ay, ay + by) - half)), y1 = Math.min(n - 1, Math.ceil(Math.max(ay, ay + by) + half));
            for (let y = y0; y <= y1; ++y) for (let x = x0; x <= x1; ++x) {
                const px = x + .5 - ax, py = y + .5 - ay, t = q > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / q)) : 0, dx = px - t * bx, dy = py - t * by, d = dx * dx + dy * dy;
                if (d < far[y * n + x]) far[y * n + x] = d;
            }
        }
        const [r, g, b] = rgb(color), o = new Uint8Array(n * n * 4);
        for (let i = 0; i < n * n; ++i) { const a = Math.max(0, Math.min(1, half - Math.sqrt(far[i]))); if (a > 0) { o[4 * i] = r * a + .5; o[4 * i + 1] = g * a + .5; o[4 * i + 2] = b * a + .5; o[4 * i + 3] = 255 * a + .5; } }
        c = upload(St.ImageContent.new_with_preferred_size(size, size), new GLib.Bytes(o), n, n);
        drawings.set(k, c);
    }
    return c;
}
export function ic(glyph, size = 15, color = T.fg) {
    const i = new Clutter.Actor({width: size, height: size, y_align: CENTER, x_align: CENTER, content: drawing(glyph, color, size)});
    i.glyph = glyph; i.color = color; i.px = size;
    return i;
}
export function paint(i, glyph = i.glyph, color = i.color) { if (glyph === i.glyph && color === i.color) return; i.glyph = glyph; i.color = color; i.content = drawing(glyph, color, i.px); }

// ---- dot pattern of the Ink style, repeated by the graphics card ----
let tile = null, tileKey = '';
export function dots(props = {}) {
    if (!T.dots) return null;
    const n = Math.max(3, Math.round(5 * E)), k = `${n}|${E}|${T.dots}`; // one dot every 5, over a whole number of pixels
    if (tileKey !== k) {
        const d = new Uint8Array(n * n * 4);
        for (let y = 0; y < n; ++y) for (let x = 0; x < n; ++x) {
            const v = Math.round(255 * T.dots * Math.max(0, Math.min(1, E + .5 - Math.hypot(x + .5 - n / 2, y + .5 - n / 2))));
            d.fill(v, (y * n + x) * 4, (y * n + x) * 4 + 4); // white, premultiplied alpha
        }
        tile = St.ImageContent.new_with_preferred_size(n / E, n / E);
        upload(tile, new GLib.Bytes(d), n, n);
        tileKey = k;
    }
    const a = new Clutter.Actor(props);
    a.set_content(tile); a.set_content_repeat(Clutter.ContentRepeat.BOTH); a.set_content_scaling_filters(Clutter.ScalingFilter.NEAREST, Clutter.ScalingFilter.NEAREST);
    return a;
}

// ---- gestures ----
/** Last place touched: the next wallpaper opens from there. */
export const lastTouch = {x: .5, y: .5};
export function noteTouch() {
    const [x, y] = global.get_pointer(), m = global.display.get_monitor_geometry(Math.max(0, global.display.get_primary_monitor()));
    lastTouch.x = Math.max(0, Math.min(1, (x - m.x) / m.width)); lastTouch.y = Math.max(0, Math.min(1, (y - m.y) / m.height));
}
export function button(className, child, onClick, {onScroll, onHover, ...props} = {}) {
    const b = new St.Button({style_class: className, child: child, can_focus: false, track_hover: true, button_mask: St.ButtonMask.ONE, ...props}); markEnds(b);
    b.set_cursor_type(Clutter.CursorType.POINTER);
    b.connect('clicked', (_, n) => { noteTouch(); onClick?.(n, b); });
    if (onScroll) onWheel(b, onScroll);
    if (onHover) b.connect('notify::hover', () => onHover(b.hover));
    return b;
}
/** Mouse wheel: calls f(±1), and adds up the small steps of touchpads. */
export function onWheel(a, f) {
    let rest = 0;
    a.reactive = true;
    a.connect('scroll-event', (_, e) => {
        const d = e.get_scroll_direction();
        if (d === Clutter.ScrollDirection.UP) f(1); else if (d === Clutter.ScrollDirection.DOWN) f(-1);
        else if (d === Clutter.ScrollDirection.SMOOTH) { rest -= e.get_scroll_delta()[1]; while (Math.abs(rest) >= 1) { const s = Math.sign(rest); rest -= s; f(s); } }
        return Clutter.EVENT_STOP;
    });
}
/** Round button without a background. */
export function roundButton(glyph, onClick, {size = 18, side = 34} = {}) {
    const i = ic(glyph, size), b = button('round', i, onClick, {width: side, height: side, y_align: CENTER});
    b.update = (n, possible = true) => { paint(i, n); b.reactive = possible; b.opacity = possible ? 255 : 90; };
    return b;
}

// ---- islands ----
export function pill(children, {onClick, onScroll, square, active, spacing} = {}) {
    const r = row({x_align: CENTER}, ...children);
    if (spacing) r.style = `spacing:${spacing}px`; else r.style = 'spacing:9px';
    const p = overlay({x_expand: true, y_expand: true}, T.dots && !active ? new St.Bin({x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.FILL, style: 'margin:1px 0', child: dots()}) : null, r);
    const c = `pill${square ? ' square' : ''}${active ? ' on' : ''}${onClick ? ' clickable' : ''}`;
    const b = onClick ? button(c, p, onClick, {onScroll}) : new St.Bin({style_class: c, child: p}); markEnds(b);
    b.height = 30; if (square) b.width = 30;
    b.y_align = CENTER;
    return b;
}

// ---- gauges ----
/** Thin progress bar. The inside is animated by Clutter, without a new layout of the rest. */
export function track(l, h, color = T.ac, ms = 700) {
    const bar = new St.Widget({style: `background-color:${color};border-radius:${h / 2}px`, height: h, width: 0});
    const f = canvas({style_class: 'groove', style: `border-radius:${h / 2}px`, width: l, height: h, y_align: CENTER}, bar);
    let wide = l, part = 0;
    f.part = (p, instant) => { part = Math.max(0, Math.min(1, p || 0)); const w = part > 0 ? Math.max(h, wide * part) : 0; if (Math.abs(w - (f.target ?? -1)) < .5) return; f.target = w; if (instant || !f.mapped) { bar.remove_all_transitions(); bar.width = w; } else animate(bar, {width: w}, ms); };
    f.wide = w => { if (w === wide) return; wide = f.width = w; f.target = -1; f.part(part, true); };
    return f;
}
export function meter(icon, color) {
    const v = txt('–', {t: 12, p: 600, n: 1, y_align: CENTER}), f = track(44, 3, color);
    v.style += 'min-width:28px;';
    const m = stack({y_align: CENTER, style: 'spacing:2px'}, row({style: 'spacing:5px'}, ic(icon, 12, color), v), f);
    const wide = () => { if (m.mapped) f.wide(Math.max(44, Math.ceil(m.get_first_child().get_preferred_width(-1)[1]))); };
    m.connect('notify::mapped', wide);
    m.update = (t, p) => { setText(v, t); wide(); f.part(p); };
    return m;
}
export function gauge(label, l, color) {
    const v = txt('', {t: 13, n: 1, x_expand: true, x_align: Clutter.ActorAlign.END}), f = track(l, 5, color);
    const g = stack({style: 'spacing:6px', width: l}, row({}, txt(label, {t: 13, p: 700}), v), f);
    g.update = (t, p) => { setText(v, t); f.part(p); };
    return g;
}
export function sliderRow(icon, l, set, toggle) {
    const i = ic(icon, 18), t = txt('', {t: 13, p: 700, n: 1, l: 46, a: Clutter.ActorAlign.END}), s = new Slider(0);
    s.style_class = 'a-slider'; s.y_align = CENTER; s.width = l - 18 - 46 - 28;
    s.set_cursor_type(Clutter.CursorType.POINTER);
    let muted = false, dragging = false;
    s.connect('notify::value', () => { if (!muted) set(s.value); });
    s.connect('drag-begin', () => { dragging = true; }); s.connect('drag-end', () => { dragging = false; });
    const g = row({height: 32, style: 'spacing:14px'}, button('', i, toggle, {y_align: CENTER}), s, t);
    g.update = (v, text, glyph) => { if (!dragging) { muted = true; s.value = v; muted = false; } setText(t, text); paint(i, glyph); };
    return g;
}

// ---- cover with rounded corners ----
/** Reads an image in another thread, crops it to a square and rounds its corners: once, when the track changes. */
async function square(path, size, radius) {
    const n = size * density(), r = radius * density(), stream = await new Promise((ok, ko) => Gio.File.new_for_path(path).read_async(GLib.PRIORITY_DEFAULT, null, (f, x) => { try { ok(f.read_finish(x)); } catch (e) { ko(e); } }));
    const loaded = await new Promise((ok, ko) => GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, 2 * n, 2 * n, true, null, (_, x) => { try { ok(GdkPixbuf.Pixbuf.new_from_stream_finish(x)); } catch (e) { ko(e); } }));
    const m = Math.min(loaded.width, loaded.height), [a, b, c] = rgb(T.sf2), backdrop = a << 16 | b << 8 | c;
    const p = loaded.new_subpixbuf((loaded.width - m) >> 1, (loaded.height - m) >> 1, m, m).composite_color_simple(n, n, GdkPixbuf.InterpType.BILINEAR, 255, 8, backdrop, backdrop).add_alpha(false, 0, 0, 0), o = p.get_pixels();
    for (let y = 0; y < r; ++y) for (let x = 0; x < r; ++x) {
        const v = Math.max(0, Math.min(1, r + .5 - Math.hypot(r - x - .5, r - y - .5)));
        if (v < 1) for (const [u, w] of [[x, y], [n - 1 - x, y], [x, n - 1 - y], [n - 1 - x, n - 1 - y]]) for (let q = w * p.rowstride + 4 * u, z = q + 4; q < z; ++q) o[q] *= v;
    }
    return upload(St.ImageContent.new_with_preferred_size(size, size), new GLib.Bytes(o), n, n);
}
/** Cover of the track; failing that, the current wallpaper. The old one stays until the new one is ready. */
export function cover(engine, size, radius) {
    const image = new Clutter.Actor({width: size, height: size}), f = canvas({width: size, height: size, y_align: CENTER}, image, new St.Widget({style: `border:${T.lw}px solid ${T.ln};border-radius:${radius}px`, width: size, height: size}));
    let seen = null, done = false; f.connect('destroy', () => { done = true; });
    f.reveal = (path, id) => {
        const k = path || id; if (k === seen) return; seen = k;
        const fallback = () => { image.content = engine.images([[id, 0, 0, size, size]], size, size, radius); };
        if (path) square(path, size, radius).then(c => { if (!done && seen === k) image.content = c; }).catch(() => { if (!done && seen === k) fallback(); }); else fallback();
    };
    return f;
}

// ---- music bars: eight steps per second, and only while they can be seen ----
export function musicBars(n, h, wide, spacing) {
    const b = row({height: h, y_align: CENTER, style: `spacing:${spacing}px`});
    const l = Array.from({length: n}, () => { const a = new Clutter.Actor({width: wide, height: h, y_align: Clutter.ActorAlign.END, background_color: color(T.ac)}); a.set_pivot_point(0, 1); a.scale_y = .2; b.add_child(a); return a; });
    let playing = false, timer = 0, step = 0;
    const tick = () => { ++step; l.forEach((a, i) => { a.scale_y = .28 + .72 * Math.abs(Math.sin(step * (.31 + i % 5 * .07) + i * 1.9) * Math.cos(step * .13 + i)); }); return GLib.SOURCE_CONTINUE; };
    const set = () => {
        const run = playing && b.mapped;
        if (run && !timer) timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 120, tick);
        else if (!run && timer) { GLib.source_remove(timer); timer = 0; }
        if (!playing) for (const a of l) a.scale_y = .2;
    };
    b.connect('notify::mapped', set); b.connect('destroy', () => { playing = false; if (timer) GLib.source_remove(timer); timer = 0; });
    b.setPlaying = v => { if (v !== playing) { playing = v; set(); } };
    return b;
}
export function color(h, a = 1) { const [r, g, b] = rgb(h); return new Cogl.Color({red: r, green: g, blue: b, alpha: Math.round(a * 255)}); }

/** Listens to signals on behalf of a panel: while it is hidden, it only remembers what to refresh when it opens. */
export class Watcher {
    constructor() { this.l = []; this.pending = new Set(); this.seen = false; }
    watch = (o, s, f) => { this.l.push([o, o.connect(s, () => { if (this.seen) f(); else this.pending.add(f); })]); };
    reveal(v) { this.seen = v; if (v) { const l = [...this.pending]; this.pending.clear(); for (const f of l) f(); } }
    end() { for (const [o, i] of this.l.splice(0)) o.disconnect(i); this.pending.clear(); }
}
/** Work done ahead of time, in slices of less than three milliseconds, and only when nothing is open. */
export class Warmup {
    constructor(idle) { this.idle = idle; this.id = 0; }
    launch(g, delay) {
        this.stop();
        const tick = () => {
            if (!this.idle()) return GLib.SOURCE_CONTINUE;
            const t = GLib.get_monotonic_time();
            try { do if (g.next().done) { this.id = 0; return GLib.SOURCE_REMOVE; } while (GLib.get_monotonic_time() - t < 2500); } catch (e) { logError(e, 'Aesthetic: warm-up'); this.id = 0; return GLib.SOURCE_REMOVE; }
            return GLib.SOURCE_CONTINUE;
        };
        this.id = GLib.timeout_add(GLib.PRIORITY_LOW, delay, () => { this.id = GLib.timeout_add(GLib.PRIORITY_LOW, 24, tick); return GLib.SOURCE_REMOVE; });
    }
    stop() { if (this.id) GLib.source_remove(this.id); this.id = 0; }
}
/** Makes an actor ignore the mouse without touching its style: making it "insensitive" would restyle everything it contains. */
export function ignorePointer(a, v = true) { Shell.util_set_hidden_from_pick(a, v); }

/** Small single timer: starting it again cancels the previous one. */
export class Delay {
    constructor(f) { this.f = f; this.id = 0; }
    after(ms) { this.stop(); this.id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { this.id = 0; this.f(); return GLib.SOURCE_REMOVE; }); }
    stop() { if (this.id) GLib.source_remove(this.id); this.id = 0; }
}
export function num(v, d = 0) { return v === undefined || v === null ? '–' : Number(v).toFixed(d).replace('.', FR ? ',' : '.'); }
/** Percentages and gigabytes, written the way the language wants. */
export const pc = v => tr('{0}%', num(v)), go = (v, d) => tr('{0} GB', num(v, d));
