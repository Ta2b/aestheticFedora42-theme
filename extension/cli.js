// Installs, stops, starts or removes the desktop. Everything stays in the home folder, no admin rights needed.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import {BEFORE, remember, without} from './conflicts.js';
import {apply, isSetUp, restore, setList, setUp, takeDown} from './setup.js';
import {FOLDER as TERMINAL, isOn, turnOff, turnOn} from './terminal.js';
import {PERSONAL, add, forget, own} from './wallpapers.js';

const UUID = 'aesthetic@ta2b', HERE = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const DATA = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'share']), CONFIG = GLib.build_filenamev([GLib.get_user_config_dir(), 'aesthetic']);
const TARGET = `${DATA}/gnome-shell/extensions/${UUID}`, FONTS = `${DATA}/fonts/aesthetic`, LINK = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'aesthetic']);
const exists = f => GLib.file_test(f, GLib.FileTest.EXISTS), isLink = f => GLib.file_test(f, GLib.FileTest.IS_SYMLINK);
const readJson = f => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(f)[1]));
const run = (...a) => { const p = Gio.Subprocess.new(a, Gio.SubprocessFlags.NONE); p.wait(null); if (!p.get_successful()) throw new Error(`${a[0]} failed`); };
const shell = () => new Gio.Settings({schema_id: 'org.gnome.shell'});
const enabled = s => s.get_strv('enabled-extensions');
function enable(s, l) { setList(s, l); Gio.Settings.sync(); }

/** aesthetic install [--desktop-only]. Copies to a folder next to the target, then swaps: an update cut short leaves nothing broken. */
async function install() {
    const whole = !ARGV.includes('--desktop-only');
    const source = exists(`${HERE}/../engine/Cargo.toml`) ? GLib.path_get_dirname(HERE) : null;
    if (!source) throw new Error('run it from the project folder: ./install.sh');
    const engine = [`${source}/aesthetic-engine`, `${source}/engine/target/release/aesthetic-engine`].find(exists);
    if (!engine) throw new Error('wallpaper program not found: it has to be compiled (see README.md)');
    const fresh = `${TARGET}.new`;
    run('mkdir', '-p', GLib.path_get_dirname(TARGET), GLib.path_get_dirname(LINK), FONTS);
    run('rm', '-rf', fresh);
    try {
        run('cp', '-r', HERE, fresh); run('cp', '-r', `${source}/assets`, `${fresh}/assets`); run('cp', engine, `${fresh}/aesthetic-engine`);
        run('glib-compile-schemas', '--strict', `${fresh}/schemas`);
    } catch (e) { run('rm', '-rf', fresh); throw e; }
    run('rm', '-rf', TARGET); run('mv', fresh, TARGET);
    run('cp', '-r', `${source}/fonts/.`, FONTS); run('fc-cache', FONTS);
    if (!exists(LINK) || isLink(LINK)) run('ln', '-sfn', `${TARGET}/aesthetic`, LINK);
    if (whole) setUp(source);
    start();
    if (whole && GLib.find_program_in_path('ghostty')) await turnOn(currentStyle());
}
function isKnown() {
    try { return Gio.DBus.session.call_sync('org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell.Extensions', 'GetExtensionInfo', new GLib.Variant('(s)', [UUID]), null, Gio.DBusCallFlags.NONE, 2000, null).deepUnpack()[0].uuid !== undefined; } catch { return false; }
}
function start() {
    if (!exists(`${TARGET}/metadata.json`)) throw new Error('not installed yet: run ./install.sh from the project folder');
    const s = shell(), l = enabled(s), off = s.get_strv('disabled-extensions');
    if (off.includes(UUID)) s.set_strv('disabled-extensions', off.filter(u => u !== UUID));
    // GNOME already knows the extension: everything changes at once. Otherwise the open session stays as it is, and conflicts are handled at the next one.
    if (isKnown()) { remember(l, UUID); enable(s, without(l, UUID)); } else enable(s, [UUID, ...l.filter(u => u !== UUID)]);
    if (isSetUp()) apply();
    if (s.get_boolean('disable-user-extensions')) print('Warning: extensions are turned off in GNOME (Extensions app).');
    print('Ready. If it does not show up right away, log out and back in.');
}
/** The desktop goes away, and the extensions it had paused come back. */
function stop() {
    if (isSetUp()) restore();
    const s = shell(), l = enabled(s).filter(u => u !== UUID); let before = [];
    try { before = readJson(BEFORE); } catch { /* nothing had been paused */ }
    enable(s, [...before, ...l.filter(u => !before.includes(u))]);
    if (exists(BEFORE)) GLib.unlink(BEFORE);
    print('GNOME is back to how it was.');
}
async function remove() {
    stop(); if (isOn()) await turnOff();
    GLib.usleep(1500000); // time for GNOME to close the extensions, which save their settings until the end
    if (isSetUp()) takeDown();
    run('rm', '-rf', TARGET, FONTS, CONFIG, PERSONAL);
    if (isLink(LINK) && GLib.file_read_link(LINK) === `${TARGET}/aesthetic`) GLib.unlink(LINK);
    run('fc-cache', `${DATA}/fonts`);
    print('Completely removed.');
}
function status() {
    const l = enabled(shell()), yes = v => v ? 'yes' : 'no', paused = exists(BEFORE) ? readJson(BEFORE).filter(u => !l.includes(u)) : [];
    print(`installed: ${yes(exists(`${TARGET}/metadata.json`))}\nenabled: ${yes(l.includes(UUID))}\npaused extensions: ${paused.join(', ') || 'none'}\nterminal, shell and GNOME settings: ${yes(isSetUp())}`);
}

/** aesthetic terminal on | off: Ghostty in the colors of the style, or as it was before. */
async function terminal() {
    const last = ARGV[1];
    if (last === 'on') {
        if (!GLib.find_program_in_path('ghostty')) throw new Error('Ghostty is not installed on this PC');
        await turnOn(currentStyle()); print('Ghostty now follows the style of the desktop. New windows show everything, open ones only the colors.');
    } else if (last === 'off') { await turnOff(); run('rm', '-rf', TERMINAL); print('Ghostty is back to how it was. Open a new window to get your own prompt again.'); }
    else print(`terminal: ${isOn() ? 'on' : 'off'}\nusage: aesthetic terminal on | off`);
}

const STYLES = ['ink', 'bands', 'sky'];
function currentStyle() { try { return STYLES.find(s => s === readJson(`${CONFIG}/settings.json`).style) ?? 'sky'; } catch { return 'sky'; } }
/** aesthetic add image.jpg [more images] [style]: without a style, the one on screen. */
function addImages() {
    const l = ARGV.slice(1), last = l.at(-1) ?? ''; let style = !exists(last) && STYLES.find(s => s === last.toLowerCase());
    if (style) l.pop(); else style = currentStyle();
    if (!l.length) throw new Error('which image? For example: aesthetic add ~/Pictures/beach.jpg sky');
    for (const f of l) print(`Wallpaper added: ${add(f, style)}`);
}
/** aesthetic forget title: removes an added wallpaper. Without a title, lists them. */
function forgetTitle() {
    const t = ARGV.slice(1).join(' '), l = Object.values(own().wallpapers).map(f => f.title);
    if (!t) { print(l.length ? l.join('\n') : 'No wallpaper added.'); return; }
    if (!forget(t)) throw new Error(`no added wallpaper is called “${t}”`);
    print('Wallpaper removed.');
}

const f = {install, start, stop, remove, status, add: addImages, forget: forgetTitle, terminal}[ARGV[0]];
if (!f) { print('usage: aesthetic start | stop | remove | status | add image.jpg [ink|bands|sky] | forget [title] | terminal on|off'); System.exit(2); }
try { await f(); } catch (e) { printerr(`aesthetic: ${e.message}`); System.exit(1); }
