// Launcher in the notch: apps, actions, files, calculations.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';

import {FR, tr} from './i18n.js';
import {NAMES, STYLES} from './palettes.js';
import {T, button, canvas, ic, overlay, paint, row, setText, txt} from './widgets.js';

const INNER = 724, CENTER = Clutter.ActorAlign.CENTER; // 780 minus two margins of 28
const CATEGORIES = [['Game', tr('Games')], ['Network', 'Internet'], ['AudioVideo', tr('Multimedia')], ['Audio', tr('Multimedia')], ['Video', tr('Multimedia')], ['Graphics', tr('Graphics')], ['Development', tr('Development')], ['Office', tr('Office')], ['Settings', tr('Settings')], ['System', tr('System')], ['Utility', tr('Utility')]];

/** Lowercase without accents, one letter for one letter: positions stay valid in the original text. */
const fold = s => Array.from(s ?? '', c => c === '’' ? "'" : c.normalize('NFD')[0].toLowerCase()).join('');
const letter = /[\p{L}\p{N}]/u;
function wordStart(n, q) { for (let i = n.indexOf(q); i >= 0; i = n.indexOf(q, i + 1)) if (i === 0 || !letter.test(n[i - 1])) return i; return -1; }
/** 0 starts with, 1 a word starts with, 2 contains, 3 letters in order, 9 nothing. */
export function score(n, q) {
    if (!q) return 9;
    if (n.startsWith(q)) return 0;
    if (wordStart(n, q) >= 0) return 1;
    if (n.includes(q)) return 2;
    let i = 0; for (const c of n) if (c === q[i]) ++i;
    return i === q.length && q.length > 2 ? 3 : 9;
}

/** Calculator: + - * / ^, parentheses, comma or point. In English, the comma of "1,000" separates thousands. */
export function compute(q) {
    const s = (FR ? q : q.replace(/(?<![\d.,])\d{1,3}(,\d{3})+(?![\d,])/g, n => n.replace(/,/g, ''))).replace(/\s/g, '').replace(/,/g, '.').replace(/[x×]/g, '*').replace(/÷/g, '/');
    if (!/^[\d+\-*/^().]+$/.test(s) || !/[\d)][+\-*/^]/.test(s)) return '';
    let i = 0;
    const eat = c => s[i] === c && ++i > 0;
    const sum = () => { let v = product(); for (;;) { if (eat('+')) v += product(); else if (eat('-')) v -= product(); else return v; } };
    const product = () => { let v = power(); for (;;) { if (eat('*')) v *= power(); else if (eat('/')) v /= power(); else return v; } };
    const power = () => { const v = unary(); return eat('^') ? v ** power() : v; };
    const unary = () => {
        if (eat('-')) return -power();
        if (eat('+')) return unary();
        if (eat('(')) { const v = sum(); return eat(')') ? v : NaN; }
        const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i)); if (!m) return NaN;
        i += m[0].length; return Number(m[0]);
    };
    const v = sum();
    if (!Number.isFinite(v) || i !== s.length) return '';
    const a = Math.abs(v), t = v !== 0 && (a < 1e-6 || a >= 1e15) ? v.toExponential() : String(Number(v.toFixed(Math.max(0, Math.trunc(11 - Math.log10(Math.max(1, a)))))));
    return FR ? t.replace('.', ',') : t;
}

let apps = null, listener = 0;
function listApps() {
    const sys = Shell.AppSystem.get_default();
    listener ||= sys.connect('installed-changed', () => { apps = null; });
    return apps ??= sys.get_installed().filter(i => i.should_show()).map(i => {
        const c = (i.get_categories() ?? '').split(';');
        return {id: i.get_id(), t: i.get_name(), g: i.get_icon(), sub: CATEGORIES.find(([k]) => c.includes(k))?.[1] ?? 'Application', keys: [i.get_name(), i.get_generic_name(), ...i.get_keywords() ?? []].map(fold)};
    });
}
export function forget() { if (listener) Shell.AppSystem.get_default().disconnect(listener); listener = 0; apps = null; }

export class Launcher {
    constructor(b, onHeight) {
        this.b = b; this.onHeight = onHeight; this.sel = 0; this.confirming = ''; this.cells = []; this.round = 0;
        this.tiles = []; this.lines = []; this.titles = []; this.iconPool = new Map(); this.key = ''; // pieces reused from one search to the next
        const l = this.lens = ic('search', 20, T.mut);
        const e = this.field = new St.Entry({style_class: 'field', hint_text: tr('Apps, files, calculations…'), width: INNER - 14 - 20 - 14 - 14, height: 34, can_focus: true});
        this.input = e.clutter_text;
        this.input.connect('text-changed', () => { this.sel = 0; this.confirming = ''; this.search(); });
        this.input.connect('key-press-event', (_, ev) => this.onKey(ev));
        l.set_position(14, 12); e.set_position(48, 5);
        this.body = canvas({x: 28, y: 24 + 61 + 18, width: INNER});
        this.actor = canvas({width: 780}, canvas({x: 28, y: 24, width: INNER, height: 61}, l, e, new St.Widget({style_class: 'rule', y: 60, width: INNER, height: 1})), this.body);
        this.actor.connect('destroy', () => { this.done = true; });
        this.fullHeight = 400; // the content comes with "open", once the launcher is on screen
    }
    /** Every time it opens: empty field, apps and files up to date. */
    open() { this.sel = 0; this.confirming = ''; if (this.input.text) this.input.text = ''; else this.search(); this.refresh(); }
    refresh() { this.b.engine.ask({o: 'recent', max: 6}).then(r => { if (this.done || !r) return; this.recent = r; if (!this.query) this.search(); }); }
    /** Loads the app icons little by little: they are there from the first letter typed. */
    *icons() {
        const l = []; for (let i = 0; i < 12; ++i) { const c = this.cell(false); c.b.hide(); l.push(c); yield; } // spare rows for the results
        for (const c of l) if (!this.cells.includes(c)) c.taken = false;
        for (const a of listApps()) { const i = this.icon(a.g, 28); i.ensure_style(); yield; }
    }
    takeFocus() { this.field.grab_key_focus(); }
    get query() { return this.input.text.trim(); }

    actions() {
        const {state} = this.b, s = SystemActions.getDefault();
        return [
            ...STYLES.map(x => ({t: tr('Switch to {0} style', NAMES[x]), i: 'pal', f: () => state.set('style', x)})),
            {t: tr('Show the next wallpaper'), i: 'img', f: () => state.step(1)},
            {t: state.animated ? tr('Freeze wallpaper') : tr('Animate wallpaper'), i: 'img', f: () => state.set('animated', !state.animated)},
            ...[['bottom', tr('Taskbar at the bottom')], ['left', tr('Taskbar on the left')], ['right', tr('Taskbar on the right')]].map(([p, n]) => ({t: n, i: 'bar', f: () => state.set('pos', p)})),
            {t: state.silent ? tr('Unmute notifications') : tr('Mute notifications'), i: 'belloff', f: () => state.set('silent', !state.silent)},
            {t: tr('Activities overview'), i: 'menu', f: () => this.b.overview()},
            {t: tr('Take a screenshot'), i: 'cam', f: () => s.activateScreenshotUI()},
            {t: tr('Go back to regular GNOME'), i: 'redo', s: 'gnome', confirm: true, f: () => this.b.leave()},
            {t: tr('Lock'), i: 'lock', ok: s.canLockScreen, f: () => s.activateLockScreen()}, {t: tr('Log out of the session'), i: 'logout', ok: s.canLogout, f: () => s.activateLogout()},
            {t: tr('Restart'), i: 'redo', ok: s.canRestart, f: () => s.activateRestart()}, {t: tr('Power off'), i: 'power', ok: s.canPowerOff, f: () => s.activatePowerOff()},
        ].filter(x => x.ok !== false);
    }
    appItem(a) { return {...a, f: () => { const x = Shell.AppSystem.get_default().lookup_app(a.id); if (x) this.b.open(x); }}; }
    fileItem(x) { return {t: x.t, sub: x.sub, g: Gio.ThemedIcon.new_from_names([x.ic, x.ic2]), f: () => { Gio.AppInfo.launch_default_for_uri_async(x.url, global.create_app_launch_context(0, -1), null, (_, r) => { try { Gio.AppInfo.launch_default_for_uri_finish(r); } catch (e) { this.b.state.notify(x.t, tr('No app can open it'), 'file'); logError(e, 'Aesthetic'); } }); }}; }

    async search() {
        const raw = this.query, q = fold(raw), round = ++this.round;
        if (!q) {
            const S = [], m = Shell.AppUsage.get_default().get_most_used().map(a => a.get_id()), fav = global.settings.get_strv('favorite-apps'), L = listApps();
            const a = [...new Set([...m.slice(0, 6), ...fav, ...m])].map(id => L.find(x => x.id === id)).filter(x => x).slice(0, 6);
            if (a.length) S.push({title: tr('Frequently used'), col: 6, l: a.map(x => this.appItem(x))});
            if (this.recent?.length) S.push({title: tr('Recent files'), col: 2, l: this.recent.map(x => this.fileItem(x))});
            return this.reveal(S, '');
        }
        const usage = Shell.AppUsage.get_default(), S = [], c = compute(raw);
        if (c) S.push({title: tr('Calculation'), l: [{t: `= ${c}`, i: 'calc', sub: tr('Copy'), raw: true, f: () => { St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, c); this.b.state.notify(`= ${c}`, tr('Result copied'), 'calc'); return true; }}]});
        // the name comes first; descriptions and keywords do not accept vague matches
        const a = listApps().map(x => [Math.min(...x.keys.map((k, i) => { const n = score(k, q); return i === 0 ? n : n < 2 ? n + 4 : 9; })), x]).filter(x => x[0] < 9)
            .sort((x, y) => x[0] - y[0] || usage.compare(x[1].id, y[1].id) || x[1].keys[0].localeCompare(y[1].keys[0])).slice(0, 5);
        if (a.length) S.push({title: tr('Applications'), l: a.map(x => this.appItem(x[1]))});
        const k = this.actions().map(x => [score(fold(x.t), q), x]).filter(x => x[0] < 3).sort((x, y) => x[0] - y[0]).slice(0, 3).map(x => x[1]);
        if (k.length) S.push({title: tr('Actions'), l: k});
        const finish = (sections, final) => {
            const list = sections.map(s => ({...s, l: [...s.l]}));
            // a real match drops the approximate ones, and the best one comes first
            const n = o => o.raw ? -1 : score(fold(o.t), q), lead = Math.min(9, ...list.map(s => Math.min(...s.l.map(n))));
            if (lead >= 0 && lead < 3) for (const s of list) s.l = s.l.filter(o => n(o) !== 3);
            list.forEach((s, i) => { s.row = Math.min(4, ...s.l.map(n)) + i / 10; });
            const R = list.filter(s => s.l.length).sort((x, y) => x.row - y.row);
            if (!R.length && final) R.push({title: tr('Nothing here matches “{0}”', raw), l: [{t: tr('Search the web'), i: 'globe', raw: true, f: () => Gio.AppInfo.launch_default_for_uri_async(`https://duckduckgo.com/?q=${encodeURIComponent(raw)}`, global.create_app_launch_context(0, -1), null, null)}]});
            if (R.length || final) this.reveal(R, q);
        };
        if (q.length <= 1) return finish(S, true);
        // Show local matches immediately so file scanning (e.g. cold NFS index) never blocks typing
        if (S.length) finish(S, false);
        const f = await this.b.engine.ask({o: 'search', q: raw, max: 4});
        if (round !== this.round || this.done) return;
        if (f?.length) S.push({title: tr('Files'), l: f.map(x => this.fileItem(x))});
        finish(S, true);
    }

    reveal(S, q) {
        const key = JSON.stringify([q, S.map(s => [s.title, s.l.map(o => [o.t, o.sub, o.i, o.id])])]), items = S.flatMap(s => s.l);
        if (key === this.key && items.length === this.cells.length) { this.cells.forEach((c, n) => { c.o = items[n]; }); this.select(Math.min(this.sel, this.cells.length - 1)); return; }
        this.key = key;
        for (const c of this.cells) { this.highlight(c, false); c.taken = false; }
        this.cells = []; let y = 0, nt = 0;
        for (const s of S) {
            const col = s.col ?? 1, tile = col === 6, gap = tile ? 6 : 10, l = Math.floor((INNER - gap * (col - 1)) / col), h = tile ? 100 : 46;
            const t = this.titles[nt] ??= this.put(txt('', {t: 12, p: 600, l: INNER - 28, x: 14, style_class: 'muted'})); ++nt;
            setText(t, s.title); t.y = y; t.show(); if (!this.ht) t.ensure_style(); this.ht ??= Math.ceil(t.get_preferred_height(-1)[1]); y += this.ht + 8;
            s.l.forEach((o, i) => { const c = this.cell(tile); this.fill(c, o, l, col === 1, q); c.b.set_position(i % col * (l + gap), y + Math.floor(i / col) * (h + 2)); });
            const n = Math.ceil(s.l.length / col); y += n * h + (n - 1) * 2 + 16;
        }
        for (const c of [...this.tiles, ...this.lines]) if (!c.taken) { c.b.hide(); this.giveBack(c); }
        for (const t of this.titles.slice(nt)) t.hide();
        y = Math.max(0, y - 16); this.body.height = y;
        if (this.sel >= this.cells.length) this.sel = 0;
        this.select(this.sel);
        this.fullHeight = 24 + 61 + 18 + y + 26;
        this.onHeight(this.fullHeight);
    }
    put(a) { this.body.add_child(a); return a; }
    /** An app or file icon, kept once loaded. */
    icon(g, size) {
        const k = `${size}|${g.to_string() ?? ''}`; let l = this.iconPool.get(k); if (!l) this.iconPool.set(k, l = []);
        let i = l.find(x => x.free);
        if (!i) { l.push(i = new St.Icon({gicon: g, icon_size: size, fallback_icon_name: size > 40 ? 'application-x-executable' : 'text-x-generic', visible: false})); this.reserve ??= this.makeReserve(); this.reserve.add_child(i); i.free = true; i.poolKey = k; }
        return i;
    }
    makeReserve() { const r = canvas({visible: false}); this.actor.add_child(r); return r; }
    /** Gives back the icon borrowed by a cell. */
    giveBack(c) { if (!c.g) return; c.g.get_parent()?.remove_child(c.g); this.reserve.add_child(c.g); c.g.free = true; c.g.hide(); c.g = null; }
    /** A free cell, or a new one. */
    cell(tile) {
        const l = tile ? this.tiles : this.lines; let c = l.find(x => !x.taken);
        if (!c) {
            c = {tile, i: ic('x', 19), g: null, on: false};
            if (tile) c.a = c.backing = canvas({height: 100}, c.i, c.t = txt('', {t: 13, p: 600, a: CENTER, x: 8, y: 67}));
            else {
                c.keyCap = new St.Bin({style_class: 'key', height: 22, y_align: CENTER, visible: false, child: txt(tr('Enter'), {})});
                c.s = txt('', {t: 13, style_class: 'muted', css: 'max-width:150px;text-align:right'}); c.t = txt('', {t: 15, p: 600, x_expand: true});
                c.a = overlay({height: 46}, c.backing = canvas({x_expand: true, y_expand: true}, c.i), row({x_expand: true, y_expand: true, y_align: Clutter.ActorAlign.FILL, style: 'spacing:12px;padding:0 14px 0 56px'}, c.t, c.s, c.keyCap));
            }
            c.b = this.put(button('cell', c.a, () => this.run(c.n), {height: tile ? 100 : 46, x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.FILL}));
            // the mouse selects when it moves, not when the list changes under it
            c.b.connect('motion-event', () => { if (this.sel !== c.n) { this.confirming = ''; this.select(c.n); } return Clutter.EVENT_PROPAGATE; });
            l.push(c);
        }
        c.taken = true; return c;
    }
    fill(c, o, l, wide, q) {
        Object.assign(c, {o, q, wide, n: this.cells.length}); this.cells.push(c);
        const sz = c.tile ? 44 : 28, gKey = o.g ? `${sz}|${o.g.to_string() ?? ''}` : null;
        let g = c.g && gKey === c.g.poolKey ? c.g : null;
        if (!g) {
            this.giveBack(c);
            if (o.g) { g = this.icon(o.g, sz); g.free = false; g.get_parent().remove_child(g); c.backing.insert_child_at_index(g, 0); g.show(); c.g = g; }
        }
        c.i.visible = !g; if (!g) { paint(c.i, o.i, T.fg); c.i.set_position(18.5, 13.5); } else if (c.tile) g.set_position((l - 44) / 2, 14); else g.set_position(14, 9);
        c.a.width = c.b.width = l;
        if (c.tile) { c.t.width = l - 16; setText(c.t, o.t); } else { c.s.visible = !!o.sub; setText(c.s, o.sub); }
        this.label(c, false); c.b.show();
    }
    /** The matching part stands out in color, or underlined on the selected row. */
    label(c, on) {
        if (c.tile) return;
        const e = s => GLib.markup_escape_text(s, -1), t = c.o.t;
        if (this.confirming && this.confirming === c.o.s) { c.t.clutter_text.set_markup(e(tr('Confirm: {0}?', t[0].toLowerCase() + t.slice(1)))); return; }
        const n = fold(t), d = c.o.raw || !c.q ? -1 : wordStart(n, c.q), i = d >= 0 ? d : c.o.raw || !c.q ? -1 : n.indexOf(c.q);
        if (i < 0) { c.t.clutter_text.set_markup(e(t)); return; }
        const L = Array.from(t), k = Array.from(c.q).length, m = e(L.slice(i, i + k).join(''));
        c.t.clutter_text.set_markup(e(L.slice(0, i).join('')) + (on ? `<u>${m}</u>` : `<span foreground="${T.ac}">${m}</span>`) + e(L.slice(i + k).join('')));
    }
    highlight(c, on) {
        if (c.on !== on) { c.on = on; if (on) c.b.add_style_class_name('selected'); else c.b.remove_style_class_name('selected'); }
        if (!c.o.g) paint(c.i, c.o.i, on ? T.onf : T.fg);
        if (c.keyCap) c.keyCap.visible = on && c.wide;
        this.label(c, on);
    }
    select(n) {
        const a = this.cells[this.sel], c = this.cells[n];
        if (a && a !== c) this.highlight(a, false);
        if (c) this.highlight(c, true);
        this.sel = n;
    }
    run(n) {
        const c = this.cells[n]; if (!c?.taken) return;
        if (c.o.confirm && this.confirming !== c.o.s) { this.confirming = c.o.s; this.select(n); return; } // asks a second time before leaving
        const keepOpen = c.o.f() === true;
        if (!keepOpen) this.b.state.close(); else this.b.state.setPanel('');
    }
    /** Nearest neighbor in the requested direction: works for lists and grids. */
    move(dx, dy) {
        const c = this.cells[this.sel]; if (!c) return;
        const m = o => { const [x, y] = o.b.get_transformed_position(), [w, h] = o.b.get_transformed_size(); return [x + w / 2, y + h / 2, w]; }, a = m(c);
        let best = -1, bd = 1e9;
        for (const o of this.cells) {
            if (o === c) continue;
            const b = m(o), x = b[0] - a[0], y = b[1] - a[1], al = dx * x + dy * y; if (al <= 2) continue;
            const d = al + 3 * Math.abs(dx ? y : x) * (dy && b[2] !== a[2] ? .2 : 1);
            if (d < bd) { bd = d; best = o.n; }
        }
        if (best >= 0) { this.confirming = ''; this.select(best); }
    }
    onKey(ev) {
        const k = ev.get_key_symbol(), v = this.input.text === '', K = Clutter;
        const f = {[K.KEY_Down]: () => this.move(0, 1), [K.KEY_Up]: () => this.move(0, -1), [K.KEY_Return]: () => this.run(this.sel), [K.KEY_KP_Enter]: () => this.run(this.sel), [K.KEY_Escape]: () => this.b.state.close(), [K.KEY_Tab]: () => { this.confirming = ''; this.select((this.sel + 1) % Math.max(1, this.cells.length)); }};
        if (v) { f[K.KEY_Right] = () => this.move(1, 0); f[K.KEY_Left] = () => this.move(-1, 0); }
        if (!f[k]) return Clutter.EVENT_PROPAGATE;
        this.b.state.touchHere(); f[k](); return Clutter.EVENT_STOP;
    }
}
