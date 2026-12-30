// fake music player (MPRIS) for the test GNOME. usage: gjs -m player.js cover
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
const V = (t, v) => new GLib.Variant(t, v), X = `<node><interface name="org.mpris.MediaPlayer2"><method name="Raise"/><property name="CanRaise" type="b" access="read"/><property name="Identity" type="s" access="read"/><property name="DesktopEntry" type="s" access="read"/></interface>
<interface name="org.mpris.MediaPlayer2.Player"><method name="PlayPause"/><method name="Next"/><method name="Previous"/><property name="CanGoNext" type="b" access="read"/><property name="CanGoPrevious" type="b" access="read"/><property name="CanPlay" type="b" access="read"/><property name="Metadata" type="a{sv}" access="read"/><property name="PlaybackStatus" type="s" access="read"/></interface></node>`;
const n = Gio.DBusNodeInfo.new_for_xml(X), L = [['The harbor at night, long version recorded live on stage', 'Example Band'], ['Dawn', 'An artist whose name is much too long to fit on a single line of the dashboard']]; let i = 0, playing = true;
const P = {PlayPause() { playing = !playing; }, Next() { i = (i + 1) % 2; }, Previous() { i = (i + 1) % 2; }, get CanGoNext() { return true; }, get CanGoPrevious() { return i > 0; }, get CanPlay() { return true; }, get PlaybackStatus() { return playing ? 'Playing' : 'Paused'; }, get Metadata() { return {'xesam:title': V('s', L[i][0]), 'xesam:artist': V('as', [L[i][1]]), 'mpris:artUrl': V('s', `file://${ARGV[0]}`)}; }};
const a = Gio.DBusExportedObject.wrapJSObject(n.interfaces.find(x => x.name === 'org.mpris.MediaPlayer2'), {Raise() {}, CanRaise: true, Identity: 'Test', DesktopEntry: ''});
const b = Gio.DBusExportedObject.wrapJSObject(n.interfaces.find(x => x.name.endsWith('Player')), P);
for (const m of ['PlayPause', 'Next', 'Previous']) { const f = P[m]; P[m] = () => { f(); b.emit_property_changed('PlaybackStatus', V('s', P.PlaybackStatus)); b.emit_property_changed('Metadata', V('a{sv}', P.Metadata)); b.emit_property_changed('CanGoPrevious', V('b', P.CanGoPrevious)); }; }
Gio.bus_own_name(Gio.BusType.SESSION, 'org.mpris.MediaPlayer2.test', 0, c => { a.export(c, '/org/mpris/MediaPlayer2'); b.export(c, '/org/mpris/MediaPlayer2'); }, null, null);
new GLib.MainLoop(null, false).run();
