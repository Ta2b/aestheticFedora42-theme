// Puts the frame, the taskbar and the wallpaper together, and takes the place of the GNOME panel while the extension is on.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import {BackgroundManager} from 'resource:///org/gnome/shell/ui/background.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {isConflict, remember, without} from './conflicts.js';
import {Engine} from './engine.js';
import {Frame} from './frame.js';
import {tr} from './i18n.js';
import {Indicators} from './indicators.js';
import {forget} from './launcher.js';
import {Room} from './room.js';
import {RoundedCorners} from './rounded-corners.js';
import {Bluetooth, Brightness, Music, Network, Notifs, PowerMode, Sound} from './services.js';
import {State} from './state.js';
import {ShowDesktop} from './show-desktop.js';
import {Taskbar} from './taskbar.js';
import * as terminal from './terminal.js';
import {Veil} from './veil.js';
import {T, canvas, Delay, fade, lastTouch, setPalette, setScale, Warmup} from './widgets.js';

const {NORMAL, OVERVIEW, POPUP} = Shell.ActionMode, EVERYWHERE = NORMAL | OVERVIEW | POPUP;

class Desktop {
    constructor(ext) {
        this.ext = ext; this.links = []; this.ids = [];
        const lm = Main.layoutManager, assets = GLib.getenv('AESTHETIC_ASSETS') ?? `${ext.path}/assets`;
        this.state = new State(assets); const {state} = this;
        this.sound = new Sound(state); this.music = new Music(); this.network = new Network(); this.bt = new Bluetooth(); this.power = new PowerMode(); this.brightness = new Brightness(); this.notifs = new Notifs(state);
        this.engine = new Engine(GLib.getenv('AESTHETIC_ENGINE') ?? ext.path, assets, state);
        this.engine.connect('click', (_, n) => { state.touchHere(); if (n === 3) state.toggle('cc'); else state.close(); });

        // the base receives mouse and keyboard. It has no style: enabling it does not restyle the whole interface
        this.base = new Clutter.Actor({name: 'aesthetic', layout_manager: new Clutter.FixedLayout(), reactive: false, clip_to_allocation: true});
        this.base.connect('destroy', () => { if (!this.destroyed) this.destroy(true); });
        this.skin = canvas({style_class: ''}); this.root = canvas(); this.skin.add_child(this.root); this.base.add_child(this.skin); // "skin" carries the style, "root" the pieces
        // Escape closes; so does Alt+Space, because GNOME keeps that shortcut for an active window
        this.base.connect('captured-event', (_, e) => {
            if (e.type() !== Clutter.EventType.KEY_PRESS) return Clutter.EVENT_PROPAGATE;
            const k = e.get_key_symbol(), altSpace = k === Clutter.KEY_space && e.get_state() & Clutter.ModifierType.MOD1_MASK;
            if (k !== Clutter.KEY_Escape && !altSpace) return Clutter.EVENT_PROPAGATE;
            if (altSpace && state.mode !== 'launch') state.toggle('launch'); else state.close();
            return Clutter.EVENT_STOP;
        });
        lm.addChrome(this.base);

        // the GNOME panel steps aside without being destroyed
        lm.untrackChrome(lm.panelBox); lm.panelBox.hide();
        this.indicators = new Indicators(this);

        this.warmup = new Warmup(() => !this.state.isOpen && this.state.mode === 'idle');
        this.pauseDelay = new Delay(() => this.engine.setPaused(this.covered));
        state.connect('mode', () => this.keyboard()); state.connect('panel', () => this.keyboard());
        // changing the style or the edge: everything is rebuilt at once, in the same place
        state.connect('style', () => this.mount()); state.connect('pos', () => this.mount()); state.connect('catalogue', () => this.mount());
        this.terminalDelay = new Delay(() => { if (terminal.isOn()) terminal.dress(state.style).catch(e => logError(e, 'Aesthetic: terminal')); }); // once the new style is on screen
        state.connect('style', () => this.terminalDelay.after(150)); this.terminalDelay.after(5000);
        this.desktop = new ShowDesktop();
        this.holdUnredirect(true); this.room = new Room(state); this.windows(); this.mount(); this.bindKeys(); this.gnome();
        this.veil = new Veil(state, lm._startingUp ? this.base : null);
        this.engine.connect('image', () => this.veil.lift(250));
        if (lm._startingUp && Main.overview.visible) { this.base.show(); this.base.opacity = 255; Main.overview.hide(); }
        lm.connectObject('monitors-changed', () => { this.mount(); this.recount(); this.veil.place(); }, this);
    }

    watch = (o, s, f) => { this.links.push([o, o.connect(s, f)]); };
    dot() { return new St.Widget({style: `background-color:${T.ac};border:2px solid ${T.sf};border-radius:5px`, width: 10, height: 10, visible: false}); }

    // ---- building ----
    mount() {
        const m = Main.layoutManager.primaryMonitor, lm_ = Main.layoutManager._startingUp; if (!m) return;
        this.unmount();
        setPalette(this.state.style); setScale(m.geometry_scale > 1 ? 1 : global.display.get_monitor_scale(m.index));
        this.W = m.width; this.H = m.height;
        this.skin.style_class = `b-${this.state.style}`;
        this.base.set_position(m.x, m.y); this.base.set_size(m.width, m.height); this.skin.set_size(m.width, m.height); this.root.set_size(m.width, m.height);
        this.frame = new Frame(this); this.taskbar = new Taskbar(this);
        this.arrange(); this.room.sync();
        if (this.grab) this.frame.launcher?.takeFocus();
        this.warmup.launch(this.frame.prepare(), lm_ ? 2500 : 1200);
    }
    unmount() {
        this.indicators.leave(); this.warmup.stop();
        for (const [o, i] of this.links.splice(0)) o.disconnect(i);
        this.taskbar?.destroy(); this.frame?.destroy(); this.taskbar = this.frame = null;
        this.root.destroy_all_children();
    }
    /** The launcher and the panels take keyboard and mouse, then give them back. */
    keyboard() {
        const {isOpen} = this.state;
        this.base.reactive = isOpen; // otherwise the Escape key would not reach it
        if (isOpen && !this.grab) { this.grab = Main.pushModal(this.base, {actionMode: POPUP}); if (this.state.mode === 'launch') this.frame.launcher?.takeFocus(); } else if (!isOpen && this.grab) { const p = this.grab; this.grab = null; Main.popModal(p); } else if (isOpen) { if (this.state.mode === 'launch') this.frame.launcher?.takeFocus(); else this.base.grab_key_focus(); }
        if (this.frame) this.frame.veil.visible = isOpen;
    }
    open(app, newWindow) {
        if (newWindow && app.can_open_new_window()) app.open_new_window(-1); else app.activate();
        if (Main.overview.visible) Main.overview.hide();
    }

    // ---- maximized windows ----
    windows() {
        const f = () => { this.room.sync(); this.recount(); }, follow = w => {
            if (!w || this.engine.windows.has(w)) return;
            this.room.follow(w);
            w.connectObject('shown', f, 'notify::maximized-horizontally', f, 'notify::maximized-vertically', f, 'notify::minimized', f, 'notify::fullscreen', f, 'workspace-changed', f, 'unmanaged', f, this);
        };
        for (const a of global.get_window_actors()) follow(a.meta_window);
        global.display.connectObject('window-created', (_, w) => { follow(w); f(); }, 'in-fullscreen-changed', f, 'window-entered-monitor', f, 'notify::focus-window', f, this);
        global.workspace_manager.connectObject('active-workspace-changed', f, this);
        this.recount();
    }
    recount() {
        if (this.destroyed) return;
        this.laterId ||= global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this.laterId = 0; if (this.destroyed || !this.root) return GLib.SOURCE_REMOVE;
            const ws = global.workspace_manager.get_active_workspace(), p = Main.layoutManager.primaryIndex, focus = global.display.focus_window, fullscreen = new Set(), coveredMonitors = new Set();
            const focusFs = Boolean(focus && !focus.minimized && !focus.is_hidden() && focus.fullscreen && focus.window_type !== Meta.WindowType.DESKTOP);
            const primaryFs = focusFs && focus.get_monitor() === p;
            let uiMax = primaryFs;
            for (const w of ws.list_windows()) if (!w.minimized && !w.is_hidden() && w.window_type !== Meta.WindowType.DESKTOP) {
                const m = w.get_monitor();
                if (w === focus && focusFs) fullscreen.add(m);
                if (w.fullscreen || w.is_maximized()) coveredMonitors.add(m);
                if (m === p && w.is_maximized()) uiMax = true;
            }
            this.covered = Main.layoutManager.monitors.every(m => coveredMonitors.has(m.index));
            this.holdUnredirect(!Main.layoutManager.monitors.every(m => fullscreen.has(m.index)));
            this.state.setMaximized(uiMax, primaryFs); this.taskbar?.syncDesk(); this.pauseDelay.after(this.covered ? 700 : 0);
            return GLib.SOURCE_REMOVE;
        });
    }

    /** With no window open, GNOME would send the live wallpaper straight to the display, without the interface on top. Only allowed when something full screen covers everything. */
    holdUnredirect(v) { if (v === !!this.held) return; this.held = v; if (v) global.compositor.disable_unredirect(); else global.compositor.enable_unredirect(); }

    // ---- panel indicators: the school's own stay visible ----
    slot(max) { this.atBottom = max; this.arrange(); }
    arrange() {
        if (this.destroyed || !this.indicators || !this.frame || !this.taskbar?.slot || !this.frame.slot?.child) return;
        const {present} = this.indicators, {slot: top} = this.frame, bottom = this.taskbar.slot, {side} = this.state;
        if (this.atBottom) this.indicators.put(bottom, side, side ? 14 : 17); else this.indicators.put(top.child.get_last_child(), false, 12);
        top.visible = present && !this.atBottom; bottom.visible = present && !!this.atBottom;
    }

    // ---- shortcuts ----
    bindKeys() {
        const {state} = this, wm = Main.wm, reg = this.settings = this.ext.getSettings(), centered = f => () => { lastTouch.x = lastTouch.y = .5; f(); };
        const l = {launcher: () => state.toggle('launch'), controls: () => state.toggle('cc'), notifications: () => state.toggle('hist'), dashboard: () => state.toggle('dash'), 'next-wallpaper': centered(() => state.step(1)), 'next-style': centered(() => state.cycle('style')), taskbar: () => state.cycle('pos'), desktop: () => { state.close(); this.desktop.toggle(); }, 'overview': () => this.overview()};
        // GNOME actions bound to the same keys stay quiet while the extension is on
        this.restores = [];
        const shell = new Gio.Settings({schema_id: 'org.gnome.shell.keybindings'});
        wm.removeKeybinding('focus-active-notification');
        this.restores.push(() => wm.addKeybinding('focus-active-notification', shell, Meta.KeyBindingFlags.NONE, NORMAL | OVERVIEW, Main.messageTray._expandActiveNotification.bind(Main.messageTray)));
        const replace = (name, f, flag, original, modes) => { wm.removeKeybinding(name); wm.addKeybinding(name, shell, flag, EVERYWHERE, f); this.restores.push(() => { wm.removeKeybinding(name); wm.addKeybinding(name, shell, flag, modes, original); }); };
        const U = Meta.KeyBindingFlags.IGNORE_AUTOREPEAT;
        replace('toggle-message-tray', () => state.toggle('hist'), U, wm._toggleCalendar.bind(wm), EVERYWHERE);
        replace('toggle-quick-settings', () => state.toggle('cc'), U, wm._toggleQuickSettings.bind(wm), EVERYWHERE);
        for (let i = 1; i < 10; ++i) replace(`switch-to-application-${i}`, () => this.taskbar?.activateNth(i), U, wm._switchToApplication.bind(wm), NORMAL | OVERVIEW);
        Meta.keybindings_set_custom_handler('activate-window-menu', l.launcher); wm.allowKeybinding('activate-window-menu', EVERYWHERE);
        this.restores.push(() => { Meta.keybindings_set_custom_handler('activate-window-menu', null); wm.allowKeybinding('activate-window-menu', NORMAL); });
        for (const [n, f] of Object.entries(l)) { wm.addKeybinding(n, reg, U, EVERYWHERE, f); this.restores.push(() => wm.removeKeybinding(n)); }
        Meta.keybindings_set_custom_handler('show-desktop', l.desktop); this.restores.push(() => Meta.keybindings_set_custom_handler('show-desktop', null));
        // Super alone: the launcher, instead of the overview
        const d = global.display, id = GObject.signal_handler_find(d, {signalId: 'overlay-key'});
        if (id) { GObject.signal_handler_block(d, id); this.restores.push(() => GObject.signal_handler_unblock(d, id)); }
        const mine = d.connect('overlay-key', () => { if (Main.overview.visible) Main.overview.hide(); else l.launcher(); });
        wm.allowKeybinding('overlay-key', EVERYWHERE);
        this.restores.push(() => { d.disconnect(mine); wm.allowKeybinding('overlay-key', NORMAL | OVERVIEW); });
    }
    overview() { this.state.close(); Main.overview.toggle(); }
    leave() { const p = GLib.build_filenamev([this.ext.path, 'aesthetic']); if (GLib.file_test(p, GLib.FileTest.IS_EXECUTABLE)) Gio.Subprocess.new([p, 'stop'], Gio.SubprocessFlags.NONE); else Main.extensionManager.disableExtension(this.ext.uuid); }

    // ---- what GNOME used to show by itself ----
    gnome() {
        const {state} = this, lm = Main.layoutManager, inj = this.inj = new InjectionManager(), osd = Main.osdWindowManager, self = this;
        const showOsd = (icon, text, part, max) => {
            const n = (icon?.get_names?.() ?? []).join(' '), v = part === undefined || part === null ? null : Math.max(0, Math.min(1, part / Math.max(1, max > 0 ? max : 1)));
            if (state.mode === 'launch' || state.mode === 'dash') return;
            if (/audio-volume/.test(n)) { if (state.panel !== 'cc') state.notch('vol', 1700); } else if (/brightness/.test(n) && v !== null && this.brightness.present) { if (state.panel !== 'cc') state.notch('lum', 1700); } else {
                const name = /microphone.*(muted|disabled)/.test(n) ? 'micoff' : /microphone/.test(n) ? 'mic' : null;
                state.notice = {osd: {name, gicon: icon, text: text || (name === 'micoff' ? tr('Microphone off') : name ? tr('Microphone on') : ''), part: v}}; state.notch('osd', 1700);
            }
        };
        inj.overrideMethod(osd, 'show', () => (icon, text, levels) => { const x = Object.values(levels ?? {})[0] ?? {}; showOsd(icon, text, x.level, x.maxLevel); });
        inj.overrideMethod(osd, 'showOne', () => (_, icon, text, part, max) => showOsd(icon, text, part, max));
        inj.overrideMethod(osd, 'showAll', () => (icon, text, part, max) => showOsd(icon, text, part, max));

        // overview: the frame fades out, and the workspaces show the live wallpaper
        Main.overview.connectObject('showing', () => { state.close(); if (!lm._startingUp) fade(this.base, false, 180); }, 'hiding', () => fade(this.base, true, 250), 'hidden', () => { this.base.remove_all_transitions(); this.base.show(); this.base.opacity = 255; }, this);
        inj.overrideMethod(BackgroundManager.prototype, '_createBackgroundActor', original => function (...a) {
            const background = original.apply(this, a), source = this._container === Main.layoutManager._backgroundGroup ? null : self.engine.actor(this._monitorIndex);
            if (source) {
                const c = new Clutter.Clone({source, reactive: false}); c.add_constraint(new Clutter.BindConstraint({source: background, coordinate: Clutter.BindCoordinate.SIZE}));
                c.add_effect(new RoundedCorners(background.content)); background.add_child(c);
            }
            return background;
        });
        if (Main.overview.visible) { this.base.hide(); this.base.opacity = 0; }
    }

    destroy(fromBaseDestroy = false) {
        if (this.destroyed) return;
        this.destroyed = true;
        const lm = Main.layoutManager, {base} = this; this.holdUnredirect(false); this.warmup.stop();
        for (const f of this.restores.reverse()) f();
        this.inj.clear(); Main.overview.disconnectObject(this); lm.disconnectObject(this); global.display.disconnectObject(this); global.workspace_manager.disconnectObject(this);
        for (const a of global.get_window_actors()) a.meta_window?.disconnectObject(this);
        this.room.destroy(); if (this.laterId) { global.compositor.get_laters().remove(this.laterId); this.laterId = 0; }
        this.pauseDelay.stop(); this.terminalDelay.stop();
        if (this.grab) { Main.popModal(this.grab); this.grab = null; }
        this.veil.lift(0); this.unmount();
        this.indicators.destroy();
        this.engine.destroy();
        for (const s of ['sound', 'music', 'network', 'bt', 'power', 'brightness', 'notifs']) this[s].destroy();
        this.state.destroy(); forget();
        this.root = this.skin = this.base = null; if (!fromBaseDestroy) base?.destroy();
        lm.trackChrome(lm.panelBox, {affectsStruts: true, trackFullscreen: true}); lm.panelBox.show();
        this.settings = null;
    }
}

export default class AestheticExtension extends Extension {
    enable() {
        const lm = Main.layoutManager;
        if (lm._startingUp) { // the session opens on the desktop, not on the overview
            const {hasOverview} = Main.sessionMode; Main.sessionMode.hasOverview = false;
            this.restore = () => { this.restore = null; Main.sessionMode.hasOverview = hasOverview; Main.panel.style = null; };
            lm.connectObject('startup-complete', () => this.restore?.(), this);
        }
        this.setAside();
        this.b = new Desktop(this);
    }
    disable() { Main.layoutManager.disconnectObject(this); this.restore?.(); this.conflictDelay?.stop(); this.b?.destroy(); this.b = this.conflictDelay = null; } // on lock too: the lock screen stays the system's own

    /** Pauses the conflicts. While a session opens, GNOME is still going through its list: the ones that follow are taken out before they start. */
    setAside() {
        const s = global.settings, l = s.get_strv('enabled-extensions'), queue = Main.extensionManager._enabledExtensions ?? [];
        if (!l.some(isConflict)) return;
        for (let j = queue.length - 1, i = queue.indexOf(this.uuid); i >= 0 && j > i; --j) if (isConflict(queue[j])) queue.splice(j, 1);
        const apply = () => { try { remember(l, this.uuid); s.set_strv('enabled-extensions', without(l, this.uuid)); } catch (e) { logError(e, 'Aesthetic: list of extensions'); } };
        // those already running wait until GNOME is done starting everything
        if (l.some(u => isConflict(u) && Main.extensionManager.lookup(u)?.state === 1)) { this.conflictDelay = new Delay(apply); this.conflictDelay.after(2500); } else apply();
    }
}
