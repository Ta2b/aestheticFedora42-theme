// Settings kept from one session to the next, and what the notch shows.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GnomeDesktop from 'gi://GnomeDesktop';
import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';

import {LANGUAGE} from './i18n.js';
import {STYLES} from './palettes.js';
import {catalogue, PERSONAL} from './wallpapers.js';
import {Delay, lastTouch, noteTouch} from './widgets.js';

const FILE = GLib.build_filenamev([GLib.get_user_config_dir(), 'aesthetic', 'settings.json']);
/** Wallpapers shown the first time, one per style. */
const DEFAULT_PICKS = {ink: '3lmrl3', bands: '1kvqr1', sky: '96w8e8'};
const POSITIONS = ['bottom', 'left', 'right'];
const date = o => new Intl.DateTimeFormat(LANGUAGE, o);
const F = {hm: date({hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}), day: date({weekday: 'short', day: 'numeric', month: 'short'}), long: date({weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}), month: date({month: 'short'})};
export const timeOf = d => F.hm.format(d);

/** Buttons of other extensions that are never shown: window tiling, always on top. The list can be changed in settings.json. */
const HIDDEN = ['tilingshell@ferrarodomenico.com', 'window-on-top@yousafesaeed.github.io'];

export class State extends EventEmitter {
    constructor(assets) {
        super();
        this.assets = assets; this.catalogue = catalogue(assets);
        GLib.mkdir_with_parents(PERSONAL, 0o755); this.monitor = Gio.File.new_for_path(PERSONAL).monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this.reload = new Delay(() => this.refresh()); this.monitor.connect('changed', (_, f, g) => { if ([f, g].some(x => x?.get_basename() === 'wallpapers.json')) this.reload.after(200); });
        let g = {};
        try { g = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(FILE)[1])); } catch { /* first time */ }
        this.style = STYLES.includes(g.style) ? g.style : 'ink';
        this.pos = POSITIONS.includes(g.pos) ? g.pos : 'bottom';
        this.animated = g.animated ?? true;
        this.picks = g.picks ?? DEFAULT_PICKS;
        this.hidden = Array.isArray(g.hidden) ? g.hidden : HIDDEN;
        this.silent = false;
        this.mode = 'idle'; this.panel = ''; this.notice = {}; this.max = false; this.fullscreen = false; this.m = {};
        this.back = new Delay(() => this.notch('idle'));
        this.saver = new Delay(() => this.save());
        this.clock = new GnomeDesktop.WallClock({time_only: true});
        this.now = new Date();
        this.tick = this.clock.connect('notify::clock', () => {
            this.now = new Date(); this.emit('time');
        });
    }
    destroy() { this.back.stop(); this.reload.stop(); this.monitor.cancel(); if (this.saver.id) { this.saver.stop(); this.save(); } this.clock.disconnect(this.tick); this.clock = null; this.disconnectAll(); }
    save() {
        try {
            GLib.mkdir_with_parents(GLib.path_get_dirname(FILE), 0o755);
            Gio.File.new_for_path(FILE).replace_contents(new TextEncoder().encode(JSON.stringify({style: this.style, pos: this.pos, animated: this.animated, picks: this.picks, hidden: this.hidden})), null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        } catch (e) { logError(e, 'Aesthetic: settings'); }
    }

    // ---- time ----
    get hm() { return F.hm.format(this.now); }
    get day() { return F.day.format(this.now); }
    get longDay() { return F.long.format(this.now); }
    get dayMonth() { return `${this.now.getDate()}\n${F.month.format(this.now).replace('.', '')}`; }

    // ---- wallpapers ----
    get shelf() { return this.catalogue.styles[this.style]; }
    get wallpaper() { return this.wallpaperOf(this.style); }
    get details() { return this.catalogue.wallpapers[this.wallpaper]; }
    wallpaperOf(s) { const r = this.catalogue.styles[s]; return r.includes(this.picks[s]) ? this.picks[s] : r[0]; }
    /** The wallpaper stays the one that was picked, one per style. */
    pick(id) { if (id === this.wallpaper) return; this.picks = {...this.picks, [this.style]: id}; this.saver.after(500); this.emit('wallpaper'); }
    /** A wallpaper has just been added or removed by hand: the list follows, and the new one is shown. */
    refresh() {
        const before = this.catalogue.wallpapers; this.catalogue = catalogue(this.assets);
        const [id] = Object.keys(this.catalogue.wallpapers).filter(x => !before[x]).slice(-1), s = STYLES.find(x => this.catalogue.styles[x].includes(id));
        if (s) { this.picks = {...this.picks, [s]: id}; this.saver.after(500); }
        if (s && s !== this.style) this.set('style', s); else { this.emit('catalogue'); this.emit('wallpaper'); }
    }
    step(d) { const r = this.shelf; this.pick(r[(r.indexOf(this.wallpaper) + d + r.length) % r.length]); }

    set(key, v) { if (this[key] === v) return; this[key] = v; if (key !== 'silent') this.saver.after(500); this.emit(key); if (key === 'style') this.emit('wallpaper'); }
    cycle(key) { const l = key === 'style' ? STYLES : POSITIONS; this.set(key, l[(l.indexOf(this[key]) + 1) % l.length]); }
    get side() { return this.pos !== 'bottom'; }

    // ---- maximized window: the top bar goes away, the taskbar becomes solid ----
    setMaximized(max, fullscreen) {
        if (max === this.max && fullscreen === this.fullscreen) return;
        const change = max !== this.max; this.max = max; this.fullscreen = fullscreen;
        if (change) this.close();
        this.emit('max', change);
    }

    // ---- notch and panels ----
    get isOpen() { return this.mode === 'launch' || this.mode === 'dash' || this.panel !== ''; }
    notch(m, ms) { this.back.stop(); const change = m !== this.mode; this.mode = m; if (ms) this.back.after(ms); this.emit('mode', change); }
    setPanel(p) { if (p !== this.panel) { this.panel = p; this.emit('panel'); } }
    close() { this.setPanel(''); if (this.mode === 'launch' || this.mode === 'dash') this.notch('idle'); }
    toggle(what) {
        const big = what === 'launch' || what === 'dash', open = big ? this.mode === what : this.panel === what;
        if (open) return this.close();
        // open before closing the other: the keyboard stays grabbed all along
        if (big) { this.notch(what); this.setPanel(''); } else { this.setPanel(what); if (this.mode === 'launch' || this.mode === 'dash') this.notch('idle'); }
    }
    notify(title, text, icon, plus = {}) { this.notice = {title, text, icon, ...plus}; this.notch('notif', plus.duration ?? 4500); }
    touchHere() { noteTouch(); }
}
