// stand-in for the power profiles service, on the bus of the test GNOME. usage: gjs -m power-service.js [refuse]
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
const N = 'org.freedesktop.UPower.PowerProfiles', V = (t, v) => new GLib.Variant(t, v), refuse = ARGV[0] === 'refuse';
let active = 'balanced';
const info = Gio.DBusNodeInfo.new_for_xml(`<node><interface name="${N}"><property name="ActiveProfile" type="s" access="readwrite"/><property name="Profiles" type="aa{sv}" access="read"/></interface></node>`).interfaces[0];
const read = k => k === 'ActiveProfile' ? V('s', active) : V('aa{sv}', ['power-saver', 'balanced', 'performance'].map(p => ({Profile: V('s', p), Driver: V('s', 'tuned')})));
Gio.bus_own_name(Gio.BusType.SESSION, N, 0, c => {
    c.register_object('/org/freedesktop/UPower/PowerProfiles', info, null, (_c, _s, _o, _i, k) => read(k), (_c, _s, _o, _i, k, v) => {
        if (refuse) return false;
        active = v.unpack(); print(`requested: ${active}`);
        c.emit_signal(null, '/org/freedesktop/UPower/PowerProfiles', 'org.freedesktop.DBus.Properties', 'PropertiesChanged', V('(sa{sv}as)', [N, {ActiveProfile: V('s', active)}, []]));
        return true;
    });
}, null, null);
new GLib.MainLoop(null, false).run();
