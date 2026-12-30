// Only in the test GNOME: runs code received over D-Bus, to drive it and take pictures.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
const X = `<node><interface name="test.Eval"><method name="Eval"><arg type="s" direction="in"/><arg type="s" direction="out"/></method></interface></node>`;
// TRACE=folder: films the opening of the session (one frame every 100 ms, kept on the graphics card, written at the end)
const TRACE = GLib.getenv('TRACE'), t0 = GLib.get_monotonic_time(), ms = () => Math.round((GLib.get_monotonic_time() - t0) / 1000), notes = [], frames = [];
function film() {
    const lm = Main.layoutManager, note = m => notes.push(`${ms()} ms: ${m}`);
    for (const s of ['startup-prepared', 'startup-complete']) lm.connect(s, () => note(s));
    Main.extensionManager.connect('extension-state-changed', (_, x) => note(`${x.uuid.split('@')[0]} -> ${['', 'active', 'inactive', 'error', 'out of date', 'loading', 'ready', '', 'stopping', 'starting'][x.state] || x.state}`));
    global.display.connect('window-created', (_, w) => { const a = w.get_compositor_private(); note(`window ${w.title ?? ''}`); a?.connectObject('first-frame', () => note(`first frame of ${w.title}`)); });
    Main.overview.connect('showing', () => note('overview')); if (Main.overview.visible) note('overview already there');
    GLib.timeout_add(GLib.PRIORITY_HIGH, 100, () => {
        const t = ms(); new Shell.Screenshot().screenshot_stage_to_content().then(([c]) => frames.push([t, c])).catch(() => {});
        if (t < (Number(GLib.getenv('TRACE_MS')) || 3500)) return true;
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => { write().catch(e => logError(e)); return false; }); return false;
    });
}
async function write() {
    GLib.file_set_contents(`${TRACE}/notes.txt`, notes.join('\n') + '\n');
    for (const [t, c] of frames) {
        const f = Gio.File.new_for_path(`${TRACE}/${String(t).padStart(5, '0')}.png`).replace(null, false, 0, null), x = c.get_texture();
        await Shell.Screenshot.composite_to_stream(x, 0, 0, x.get_width(), x.get_height(), .25, null, 0, 0, 1, f); f.close(null);
    }
    GLib.file_set_contents(`${TRACE}/done`, '');
}
export default class E extends Extension {
    enable() {
        if (TRACE && !notes.length) { notes.push('0 ms: first extensions'); film(); }
        globalThis.Main = Main;
        global.context.unsafe_mode = true;
        this.d = Gio.DBusExportedObject.wrapJSObject(X, {
            EvalAsync: async ([c], inv) => {
                let r;
                try { r = await (new (Object.getPrototypeOf(async function () {}).constructor)('Main', 'Gio', 'GLib', c))(Main, Gio, GLib); r = JSON.stringify(r ?? null) } catch (e) { r = 'ERROR ' + e + '\n' + e.stack }
                inv.return_value(new GLib.Variant('(s)', [r ?? 'null']));
            },
        });
        this.d.export(Gio.DBus.session, '/test');
        this.n = Gio.DBus.session.own_name('test.Eval', 0, null, null);
        if (!TRACE) Main.overview.hide();
    }
    disable() { this.d.unexport(); Gio.DBus.session.unown_name(this.n) }
}
