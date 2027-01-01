// Apps that keep running without a window. GNOME shows nothing for them: this gives a place to the icon they offer (the StatusNotifierItem
// protocol, used by Discord, Steam, Telegram...) and to the Flatpak apps the system knows to be in the background. Nothing runs between two signals.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {tr} from './i18n.js';
import {button, Delay, density, row, upload} from './widgets.js';

const ITEM = 'org.kde.StatusNotifierItem', WATCHER = 'org.kde.StatusNotifierWatcher', MENU = 'com.canonical.dbusmenu', PROPS = 'org.freedesktop.DBus.Properties';
const BACKGROUND = ['org.freedesktop.background.Monitor', '/org/freedesktop/background/monitor'], DBUS = ['org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus'];
const XML = `<node><interface name="${WATCHER}">
<method name="RegisterStatusNotifierItem"><arg type="s" direction="in"/></method><method name="RegisterStatusNotifierHost"><arg type="s" direction="in"/></method>
<property name="RegisteredStatusNotifierItems" type="as" access="read"/><property name="IsStatusNotifierHostRegistered" type="b" access="read"/><property name="ProtocolVersion" type="i" access="read"/>
<signal name="StatusNotifierItemRegistered"><arg type="s"/></signal><signal name="StatusNotifierItemUnregistered"><arg type="s"/></signal><signal name="StatusNotifierHostRegistered"/>
</interface></node>`;
const QUIT = /^(quit|exit|quitter|fermer)\b/i; // the line people look for gets an icon
const SIZE = 16, SIDE = 22, CENTER = Clutter.ActorAlign.CENTER;

const bus = Gio.DBus.session, V = (t, v) => new GLib.Variant(t, v);
const call = (name, path, iface, method, args = null, start = false) => new Promise((ok, ko) => bus.call(name, path, iface, method, args, null, start ? Gio.DBusCallFlags.NONE : Gio.DBusCallFlags.NO_AUTO_START, 3000, null, (c, r) => { try { ok(c.call_finish(r).deepUnpack()); } catch (e) { ko(e); } }));
const quiet = p => p.catch(() => null); // an app that does not answer, or answers "unknown method", is nothing to report
const readFile = f => new Promise(ok => Gio.File.new_for_path(f).load_contents_async(null, (o, r) => { try { ok(new TextDecoder().decode(o.load_contents_finish(r)[1])); } catch { ok(''); } }));
const appOf = id => Shell.AppSystem.get_default().lookup_app(`${id}.desktop`);
let known = []; // the lock screen turns the extension off, and most apps only introduce themselves once
const iconThemes = new Map();
function themeFor(folder) {
    const k = folder || '';
    let t = iconThemes.get(k);
    if (!t) { t = new St.IconTheme(); if (folder) t.append_search_path(folder); iconThemes.set(k, t); }
    return t;
}

/** The icon an app offers, and its menu. */
class Item {
    constructor(tray, name, path) {
        this.tray = tray; this.name = name; this.path = path; this.key = name + path; this.p = {}; this.tries = 0;
        this.refresh = new Delay(() => this.load());
        const changed = () => this.refresh.after(60); // several at once count as one
        this.subs = [[ITEM, null], [PROPS, 'PropertiesChanged']].map(([iface, signal]) => bus.signal_subscribe(name, iface, signal, path, null, Gio.DBusSignalFlags.NONE, changed));
        this.watch = Gio.bus_watch_name_on_connection(bus, name, Gio.BusNameWatcherFlags.NONE, null, () => tray.drop(this));
        this.load(); this.origin();
    }
    destroy() { this.gone = true; this.refresh.stop(); for (const s of this.subs) bus.signal_unsubscribe(s); Gio.bus_unwatch_name(this.watch); this.b?.destroy(); this.b = null; }
    get(k) { const v = this.p[k]; return v instanceof GLib.Variant ? v.deepUnpack() : v; }
    async load() {
        const r = await quiet(call(this.name, this.path, PROPS, 'GetAll', V('(s)', [ITEM]))); if (this.gone) return;
        if (!r) { if (++this.tries < 4) this.refresh.after(400 * this.tries); else this.tray.drop(this); return; } // some apps introduce themselves before they are ready
        this.tries = 0; [this.p] = r; this.gicon = this.picture(); this.ready = true; this.tray.changed();
    }
    /** A Flatpak app goes through a relay, which knows its name. */
    async origin() {
        const r = await quiet(call(...DBUS, 'GetConnectionUnixProcessID', V('(s)', [this.name]))); if (!r) return;
        this.flatpak = (await readFile(`/proc/${r[0]}/root/.flatpak-info`)).match(/^\[Application\]\nname=(.+)$/m)?.[1];
        if (this.flatpak && !this.gone) { if (this.ready) this.gicon = this.picture(); this.tray.changed(); }
    }
    get title() { return this.get('Title') || this.get('ToolTip')?.[2] || appOf(this.flatpak)?.get_name() || this.get('Id') || ''; }
    get visible() { return !!this.ready && this.get('Status') !== 'Passive'; }
    picture() {
        const urgent = this.get('Status') === 'NeedsAttention';
        for (const k of urgent ? ['AttentionIcon', 'Icon'] : ['Icon']) {
            const i = this.named(this.get(`${k}Name`)) ?? this.drawn(this.get(`${k}Pixmap`)); if (i) return i;
        }
        return appOf(this.flatpak)?.get_icon() ?? new Gio.ThemedIcon({name: 'application-x-executable'});
    }
    named(n) {
        if (!n) return null;
        if (n.startsWith('/')) return GLib.file_test(n, GLib.FileTest.EXISTS) ? new Gio.FileIcon({file: Gio.File.new_for_path(n)}) : null;
        const folder = this.get('IconThemePath'), theme = themeFor(folder);
        const file = theme.lookup_icon(n, SIZE * density(), St.IconLookupFlags.FORCE_SIZE)?.get_filename();
        return !file ? null : folder && file.startsWith(folder) ? new Gio.FileIcon({file: Gio.File.new_for_path(file)}) : new Gio.ThemedIcon({name: n});
    }
    /** The smallest picture that is still sharp. */
    drawn(l) {
        const good = (l ?? []).filter(([w, h, d]) => w > 0 && h > 0 && w <= 1024 && h <= 1024 && d.length >= w * h * 4).sort((a, b) => a[0] - b[0]);
        const p = good.find(([w]) => w >= SIZE * density()) ?? good.at(-1); if (!p) return null;
        return upload(St.ImageContent.new_with_preferred_size(p[0], p[1]), new GLib.Bytes(p[2]), p[0], p[1], Cogl.PixelFormat.ARGB_8888);
    }

    async tell(method, ...args) { return await quiet(call(this.name, this.path, ITEM, method, V(`(${args.map(a => typeof a === 'string' ? 's' : 'i').join('')})`, args))) !== null; }
    /** Left click: the app comes back. Those that only have a menu open it. */
    async open(x, y) {
        if (this.get('ItemIsMenu')) return false;
        const token = global.create_app_launch_context(0, -1).get_startup_notify_id(Gio.AppInfo.create_from_commandline('true', this.title || 'app', Gio.AppInfoCreateFlags.SUPPORTS_STARTUP_NOTIFICATION), []);
        if (token) await this.tell('ProvideXdgActivationToken', token); // without it, GNOME would only say that the window is ready
        return this.tell('Activate', x, y);
    }
    get menuPath() { const m = this.get('Menu'); return m && m !== '/' && !m.includes('NO_DBUSMENU') ? m : null; }
    async lines(id = 0) {
        const path = this.menuPath; if (!path) return [];
        await quiet(call(this.name, path, MENU, 'AboutToShow', V('(i)', [id]))); // some only fill their menu now
        const r = await quiet(call(this.name, path, MENU, 'GetLayout', V('(iias)', [id, -1, []]))); if (!r) return [];
        const l = r[1][2].map(v => v.deepUnpack()).map(([n, props]) => {
            const g = (k, d) => props[k]?.deepUnpack() ?? d; if (!g('visible', true)) return null;
            if (g('type', '') === 'separator') return {line: true};
            const more = g('children-display', '') === 'submenu', text = g('label', '').replace(/_(.)/g, '$1');
            return {text, off: !g('enabled', true), icon: more ? 'chevron' : g('toggle-type', '') && g('toggle-state', 0) === 1 ? 'check' : QUIT.test(text) ? 'x' : null, turned: more, children: more ? () => this.lines(n) : null,
                run: () => quiet(call(this.name, path, MENU, 'Event', V('(isvu)', [n, 'clicked', V('s', ''), Clutter.get_current_event_time()])))};
        }).filter(x => x && (x.line || x.text));
        return l.filter((x, i) => !x.line || (i > 0 && i < l.length - 1 && !l[i - 1].line)); // a line only between two things
    }
}

/** A Flatpak app the system knows to be running without a window, and that offers no icon. */
class Background {
    constructor(id, app) { this.key = `flatpak:${id}`; this.flatpak = id; this.app = app; this.gicon = app.get_icon(); this.visible = true; }
    get title() { return this.app.get_name(); }
    destroy() { this.b?.destroy(); this.b = null; }
    async open() { this.app.activate(); return true; }
    async lines() { return [{text: tr('Open'), icon: 'plus', run: () => this.app.activate()}, {text: tr('Quit {0}', this.title), icon: 'x', run: () => this.quit()}]; }
    quit() {
        const kill = () => { try { Gio.Subprocess.new(['flatpak', 'kill', this.flatpak], Gio.SubprocessFlags.STDERR_SILENCE); } catch (e) { logError(e, 'Aesthetic: background app'); } };
        this.app.activate_action('quit', null, 0, -1, null, (a, r) => { try { if (!a.activate_action_finish(r)) kill(); } catch { kill(); } });
    }
}

export class Tray {
    /** onChange: something appeared, left, or looks different. menu(item, lines): opens the menu next to item.b. */
    constructor(onChange, menu) {
        this.items = new Map(); this.apps = new Map(); this.onChange = onChange; this.menu = menu;
        this.a = row({visible: false, x_align: CENTER, style: 'spacing:3px'});
        this.object = Gio.DBusExportedObject.wrapJSObject(XML, this); this.object.export(bus, '/StatusNotifierWatcher');
        this.nameId = bus.own_name(WATCHER, Gio.BusNameOwnerFlags.NONE, () => { this.owner = true; this.object.emit_signal('StatusNotifierHostRegistered', null); this.find(); }, () => { this.owner = false; }); // another extension may already do this: its icons come with the other indicators
        this.monitor = bus.signal_subscribe(BACKGROUND[0], PROPS, 'PropertiesChanged', BACKGROUND[1], null, Gio.DBusSignalFlags.NONE, () => this.readBackground());
        this.readBackground();
    }
    destroy() {
        this.gone = true; known = [...this.items.values()].map(i => [i.name, i.path]);
        bus.signal_unsubscribe(this.monitor); bus.unown_name(this.nameId); this.object.unexport();
        for (const i of [...this.items.values(), ...this.apps.values()]) i.destroy();
        this.items.clear(); this.apps.clear(); this.a.destroy();
    }

    // ---- what the apps talk to ----
    get RegisteredStatusNotifierItems() { return [...this.items.keys()]; }
    get IsStatusNotifierHostRegistered() { return true; }
    get ProtocolVersion() { return 0; }
    RegisterStatusNotifierHost() {}
    RegisterStatusNotifierItemAsync([service], invocation) {
        const i = service.indexOf('/'); // a bus name, an object path, or both
        this.add(invocation.get_sender(), i < 0 ? '/StatusNotifierItem' : service.slice(i)); invocation.return_value(null);
    }
    add(name, path) {
        if (this.gone || this.items.has(name + path) || !GLib.Variant.is_object_path(path)) return;
        const i = new Item(this, name, path); this.items.set(i.key, i); this.object.emit_signal('StatusNotifierItemRegistered', V('(s)', [i.key]));
    }
    drop(i) { if (this.items.get(i.key) !== i) return; this.items.delete(i.key); i.destroy(); this.object.emit_signal('StatusNotifierItemUnregistered', V('(s)', [i.key])); this.changed(); }
    /** Apps opened before the extension. */
    async find() {
        const names = (await quiet(call(...DBUS, 'ListNames')))?.[0] ?? [];
        for (const [name, path] of known.splice(0)) if (names.includes(name)) this.add(name, path);
        for (const n of names) if (n.startsWith(`${ITEM}-`)) { const r = await quiet(call(...DBUS, 'GetNameOwner', V('(s)', [n]))); if (r) this.add(r[0], '/StatusNotifierItem'); }
    }
    async readBackground() {
        const r = await quiet(call(...BACKGROUND, PROPS, 'Get', V('(ss)', [BACKGROUND[0], 'BackgroundApps']))); if (this.gone || !r) return;
        const ids = new Set(r[0].deepUnpack().map(a => a.app_id?.deepUnpack()).filter(Boolean));
        for (const [id, a] of this.apps) if (!ids.has(id)) { a.destroy(); this.apps.delete(id); }
        for (const id of ids) { const app = appOf(id); if (app && !this.apps.has(id)) this.apps.set(id, new Background(id, app)); }
        this.changed();
    }

    // ---- on screen ----
    changed() {
        if (this.gone) return;
        const shown = new Set([...this.items.values()].filter(i => i.visible).map(i => i.flatpak)); // an app that has its own icon does not need ours
        let n = 0;
        for (const i of [...this.items.values(), ...this.apps.values()]) {
            const on = i.visible && !(i instanceof Background && shown.has(i.flatpak));
            if (on && !i.b) this.build(i);
            if (i.b) { i.b.visible = on; i.i.gicon = i.gicon; i.b.accessible_name = i.title; }
            if (on) ++n;
        }
        this.a.visible = n > 0; this.onChange();
    }
    build(i) {
        i.i = new St.Icon({icon_size: SIZE, x_align: CENTER, y_align: CENTER});
        const at = () => { const [x, y] = i.b.get_transformed_position(), [w, h] = i.b.get_transformed_size(); return [Math.round(x + w / 2), Math.round(y + h / 2)]; };
        const menu = async () => { const l = await i.lines(); if (!i.b) return; if (l.length) this.menu(i, l); else i.tell?.('ContextMenu', ...at()); };
        i.b = button('arrow', i.i, async n => { if (n === 3 || (n === 1 && !await i.open(...at()))) menu(); else if (n === 2) i.tell?.('SecondaryActivate', ...at()); },
            {width: SIDE, height: SIDE, x_align: CENTER, y_align: CENTER, button_mask: St.ButtonMask.ONE | St.ButtonMask.TWO | St.ButtonMask.THREE, onScroll: d => i.tell?.('Scroll', d * 120, 'vertical')});
        this.a.add_child(i.b);
    }
}
