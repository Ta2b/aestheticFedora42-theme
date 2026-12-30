// Stand-in for an app running in the background: an icon, a menu, and a log of what it is told. usage: gjs -m tray-app.js [name] [color rrggbb]
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

const [name = 'Test app', color = 'ff7ab8'] = ARGV, N = 24, V = (t, v) => new GLib.Variant(t, v), loop = new GLib.MainLoop(null, false);
const c = [0, 2, 4].map(i => parseInt(color.slice(i, i + 2), 16)), pixels = new Uint8Array(N * N * 4);
for (let i = 0; i < N * N; ++i) { const d = Math.hypot(i % N - 11.5, Math.floor(i / N) - 11.5); pixels.set([d < 11 ? 255 : 0, ...c], i * 4); }
let muted = true;
const line = (id, label, more = {}, children = []) => V('(ia{sv}av)', [id, {...label ? {label: V('s', label)} : {}, ...more}, children]);
const tree = () => [0, {'children-display': V('s', 'submenu')}, [
    line(1, `_Open ${name}`), line(2, null, {type: V('s', 'separator')}),
    line(3, 'Mute', {'toggle-type': V('s', 'checkmark'), 'toggle-state': V('i', muted ? 1 : 0)}), line(4, 'Checking for updates', {enabled: V('b', false)}),
    line(5, 'Hidden', {visible: V('b', false)}), line(6, 'Status', {'children-display': V('s', 'submenu')}, [line(61, 'Online'), line(62, 'Away')]),
    line(7, null, {type: V('s', 'separator')}), line(8, `Quit ${name}`)]];
const ITEM = `<node><interface name="org.kde.StatusNotifierItem">
<property name="Id" type="s" access="read"/><property name="Title" type="s" access="read"/><property name="Status" type="s" access="read"/><property name="IconPixmap" type="a(iiay)" access="read"/><property name="Menu" type="o" access="read"/><property name="ItemIsMenu" type="b" access="read"/>
<method name="Activate"><arg type="i" direction="in"/><arg type="i" direction="in"/></method><method name="ProvideXdgActivationToken"><arg type="s" direction="in"/></method></interface></node>`;
const MENU = `<node><interface name="com.canonical.dbusmenu">
<method name="AboutToShow"><arg type="i" direction="in"/><arg type="b" direction="out"/></method><method name="Event"><arg type="i" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="in"/><arg type="u" direction="in"/></method>
<method name="GetLayout"><arg type="i" direction="in"/><arg type="i" direction="in"/><arg type="as" direction="in"/><arg type="u" direction="out"/><arg type="(ia{sv}av)" direction="out"/></method></interface></node>`;
const item = Gio.DBusExportedObject.wrapJSObject(ITEM, {
    Id: 'test', Title: name, Status: 'Active', IconPixmap: [[N, N, pixels]], Menu: '/MenuBar', ItemIsMenu: false,
    Activate() { print(`${name}: opened`); }, ProvideXdgActivationToken(t) { print(`${name}: token ${t ? 'received' : 'empty'}`); },
});
item.export(Gio.DBus.session, '/StatusNotifierItem');
const menu = Gio.DBusExportedObject.wrapJSObject(MENU, {
    AboutToShow() { return false; },
    GetLayoutAsync([id], invocation) { const t = tree(), found = id ? t[2].map(v => v.deepUnpack()).find(x => x[0] === id) : t; invocation.return_value(V('(u(ia{sv}av))', [1, found])); },
    Event(id, type) { print(`${name}: ${type} ${id}`); if (id === 3) muted = !muted; if (id === 8) GLib.timeout_add(0, 50, () => { loop.quit(); return false; }); },
});
menu.export(Gio.DBus.session, '/MenuBar'); globalThis.keep = [item, menu]; // otherwise they would be collected
Gio.DBus.session.own_name(`org.kde.StatusNotifierItem-${new Gio.Credentials().get_unix_pid()}-1`, Gio.BusNameOwnerFlags.NONE, () => {
    Gio.bus_watch_name(Gio.BusType.SESSION, 'org.kde.StatusNotifierWatcher', Gio.BusNameWatcherFlags.NONE, (con, watcher) => con.call(watcher, '/StatusNotifierWatcher', watcher, 'RegisterStatusNotifierItem', V('(s)', ['/StatusNotifierItem']), null, 0, -1, null, null), null);
}, null);
loop.run(); System.exit(0);
