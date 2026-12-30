// doublure du service d'alimentation, sur le bus du GNOME d'essai. usage : gjs -m alim.js [refuse]
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
const N = 'org.freedesktop.UPower.PowerProfiles', V = (t, v) => new GLib.Variant(t, v), refuse = ARGV[0] === 'refuse';
let actif = 'balanced';
const info = Gio.DBusNodeInfo.new_for_xml(`<node><interface name="${N}"><property name="ActiveProfile" type="s" access="readwrite"/><property name="Profiles" type="aa{sv}" access="read"/></interface></node>`).interfaces[0];
const lit = k => k === 'ActiveProfile' ? V('s', actif) : V('aa{sv}', ['power-saver', 'balanced', 'performance'].map(p => ({Profile: V('s', p), Driver: V('s', 'tuned')})));
Gio.bus_own_name(Gio.BusType.SESSION, N, 0, c => {
    c.register_object('/org/freedesktop/UPower/PowerProfiles', info, null, (_c, _s, _o, _i, k) => lit(k), (_c, _s, _o, _i, k, v) => {
        if (refuse) return false;
        actif = v.unpack(); print(`demandé : ${actif}`);
        c.emit_signal(null, '/org/freedesktop/UPower/PowerProfiles', 'org.freedesktop.DBus.Properties', 'PropertiesChanged', V('(sa{sv}as)', [N, {ActiveProfile: V('s', actif)}, []]));
        return true;
    });
}, null, null);
new GLib.MainLoop(null, false).run();
