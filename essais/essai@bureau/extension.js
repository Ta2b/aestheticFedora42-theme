// Seulement dans le GNOME d'essai : exécute du code reçu par D-Bus, pour piloter et photographier.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
const X = `<node><interface name="essai.Eval"><method name="Eval"><arg type="s" direction="in"/><arg type="s" direction="out"/></method></interface></node>`;
// TRACE=dossier : filme l'ouverture de session (une image toutes les 100 ms, gardée sur la carte graphique, écrite à la fin)
import Shell from 'gi://Shell';
const TRACE = GLib.getenv('TRACE'), t0 = GLib.get_monotonic_time(), ms = () => Math.round((GLib.get_monotonic_time() - t0) / 1000), notes = [], vues = [];
function filme() {
    const lm = Main.layoutManager, dit = m => notes.push(`${ms()} ms : ${m}`);
    for (const s of ['startup-prepared', 'startup-complete']) lm.connect(s, () => dit(s));
    Main.extensionManager.connect('extension-state-changed', (_, x) => dit(`${x.uuid.split('@')[0]} -> ${['', 'active', 'inactive', 'erreur', 'dépassée', 'chargement', 'prête', '', 'arrêt', 'lancement'][x.state] || x.state}`));
    global.display.connect('window-created', (_, w) => { const a = w.get_compositor_private(); dit(`fenêtre ${w.title ?? ''}`); a?.connectObject('first-frame', () => dit(`première image de ${w.title}`)); });
    Main.overview.connect('showing', () => dit('vue d’ensemble')); if (Main.overview.visible) dit('vue d’ensemble déjà là');
    GLib.timeout_add(GLib.PRIORITY_HIGH, 100, () => {
        const t = ms(); new Shell.Screenshot().screenshot_stage_to_content().then(([c]) => vues.push([t, c])).catch(() => {});
        if (t < (Number(GLib.getenv('TRACE_MS')) || 3500)) return true;
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => { ecrit().catch(e => logError(e)); return false; }); return false;
    });
}
async function ecrit() {
    GLib.file_set_contents(`${TRACE}/notes.txt`, notes.join('\n') + '\n');
    for (const [t, c] of vues) {
        const f = Gio.File.new_for_path(`${TRACE}/${String(t).padStart(5, '0')}.png`).replace(null, false, 0, null), x = c.get_texture();
        await Shell.Screenshot.composite_to_stream(x, 0, 0, x.get_width(), x.get_height(), .25, null, 0, 0, 1, f); f.close(null);
    }
    GLib.file_set_contents(`${TRACE}/fini`, '');
}
export default class E extends Extension {
    enable() {
        if (TRACE && !notes.length) { notes.push('0 ms : premières extensions'); filme(); }
        globalThis.Main = Main;
        global.context.unsafe_mode = true;
        this.d = Gio.DBusExportedObject.wrapJSObject(X, {
            EvalAsync: async ([c], inv) => {
                let r;
                try { r = await (new (Object.getPrototypeOf(async function () {}).constructor)('Main', 'Gio', 'GLib', c))(Main, Gio, GLib); r = JSON.stringify(r ?? null) } catch (e) { r = 'ERREUR ' + e + '\n' + e.stack }
                inv.return_value(new GLib.Variant('(s)', [r ?? 'null']));
            },
        });
        this.d.export(Gio.DBus.session, '/essai');
        this.n = Gio.DBus.session.own_name('essai.Eval', 0, null, null);
        if (!TRACE) Main.overview.hide();
    }
    disable() { this.d.unexport(); Gio.DBus.session.unown_name(this.n) }
}
