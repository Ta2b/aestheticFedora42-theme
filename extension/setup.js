// What goes around the desktop: companion extensions, window theme, GNOME settings, shell. Everything put in place is written down, so that removing takes out exactly that.
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';

const HOME = GLib.get_home_dir(), DATA = `${HOME}/.local/share`, BIN = `${HOME}/.local/bin`, FOLDER = GLib.build_filenamev([GLib.get_user_config_dir(), 'aesthetic']), RECORD = `${FOLDER}/setup.json`;
const THEME = 'Rosepine-B-LB-Dark', USER_THEME = 'user-theme@gnome-shell-extensions.gcampax.github.com';
/** In the order GNOME starts them. */
const COMPANIONS = [USER_THEME, 'rounded-window-corners@fxgn', 'tilingshell@ferrarodomenico.com', 'transparent-window-moving@noobsai.github.com', 'pip-on-top@rafostar.github.com'];
const GHOSTTY = 'com.mitchellh.ghostty.desktop', PINNED = ['org.gnome.Nautilus.desktop', 'org.mozilla.firefox.desktop', GHOSTTY, 'com.microsoft.VSCode.desktop'];
const INTERFACE = 'org.gnome.desktop.interface', WM = 'org.gnome.desktop.wm.keybindings';
const SETTINGS = [
    [INTERFACE, 'color-scheme', "'prefer-dark'"], [INTERFACE, 'accent-color', "'teal'"], [INTERFACE, 'gtk-theme', `'${THEME}'`], [INTERFACE, 'enable-hot-corners', 'false'],
    [INTERFACE, 'font-name', "'Roboto Medium 11 @wght=500'"], [INTERFACE, 'monospace-font-name', "'Roboto Mono 11'"], [INTERFACE, 'font-antialiasing', "'rgba'"], [INTERFACE, 'font-hinting', "'slight'"],
    ['org.gnome.shell.extensions.user-theme', 'name', `'${THEME}'`],
    ['org.gnome.desktop.wm.preferences', 'button-layout', "':minimize,maximize,close'"],
    // Alt+Tab goes through windows, not apps; Super+Shift+S takes a screenshot
    [WM, 'switch-windows', "['<Alt>Tab']"], [WM, 'switch-windows-backward', "['<Shift><Alt>Tab']"], [WM, 'switch-applications', '[]'], [WM, 'switch-applications-backward', '[]'],
    ['org.gnome.shell.keybindings', 'show-screenshot-ui', "['Print', '<Super><Shift>s']"],
];
/** Tiling Shell takes these over by itself. Written down too: if it goes away before it has given them back, we do it. */
const TILING = 'tilingshell@ferrarodomenico.com', TAKEN = [['org.gnome.mutter', 'edge-tiling', 'false'], ['org.gnome.mutter.keybindings', 'toggle-tiled-left', '@as []'], ['org.gnome.mutter.keybindings', 'toggle-tiled-right', '@as []'], [WM, 'maximize', '@as []'], [WM, 'unmaximize', '@as []']];

const exists = f => GLib.file_test(f, GLib.FileTest.EXISTS), text = f => new TextDecoder().decode(GLib.file_get_contents(f)[1]), json = f => JSON.parse(text(f));
const run = (...a) => { const p = Gio.Subprocess.new(a, Gio.SubprocessFlags.NONE); p.wait(null); if (!p.get_successful()) throw new Error(`${a[0]} failed`); };
const write = (f, t) => { const file = Gio.File.new_for_path(f), k = Gio.FileCreateFlags.NONE; if (t) file.replace_contents(new TextEncoder().encode(t), null, false, k, null); else file.replace(null, false, k, null).close(null); }; // follows links: a ~/.bashrc kept elsewhere stays there

export const isSetUp = () => exists(RECORD);
/** files: what was copied. enabled: extensions turned on. settings: [schema, key, value before or null, ours]. bashrc: "added" to an existing file, or "created". */
function read() { try { return {files: [], enabled: [], settings: [], ...json(RECORD)}; } catch { return {files: [], enabled: [], settings: []}; } }
function save(r) { GLib.mkdir_with_parents(FOLDER, 0o755); GLib.file_set_contents(RECORD, JSON.stringify(r, null, 1)); }

/** Copies something new. What the person already had stays theirs; what comes from here is updated. */
function put(r, from, to, elsewhere = []) {
    if (!r.files.includes(to)) { if ([to, ...elsewhere].some(exists)) return; r.files.push(to); save(r); } // written down first: an install cut short can still be undone
    run('mkdir', '-p', GLib.path_get_dirname(to)); run('rm', '-rf', `${to}.new`); run('cp', '-r', from, `${to}.new`); run('rm', '-rf', to); run('mv', `${to}.new`, to);
}
const version = d => { try { return json(`${d}/metadata.json`).version ?? 0; } catch { return -1; } };

/** The files. source: the project folder. */
export function setUp(source) {
    const r = read(), from = `${source}/setup`; save(r);
    for (const u of COMPANIONS) { const to = `${DATA}/gnome-shell/extensions/${u}`; if (version(to) < version(`${from}/extensions/${u}`)) put(r, `${from}/extensions/${u}`, to, [`/usr/share/gnome-shell/extensions/${u}`]); } // GNOME may have updated ours since
    put(r, `${from}/themes/${THEME}`, `${DATA}/themes/${THEME}`, [`${HOME}/.themes/${THEME}`, `/usr/share/themes/${THEME}`]);
    put(r, `${from}/blesh`, `${DATA}/blesh`);
    for (const p of ['starship', 'fzf', 'eza', 'bat', 'fd']) if (exists(`${source}/downloads/${p}`)) put(r, `${source}/downloads/${p}`, `${BIN}/${p}`);
    run('rm', '-rf', `${FOLDER}/bash`); run('cp', '-r', `${from}/bash`, `${FOLDER}/bash`);
    shell(r);
}

const BASHRC = `${HOME}/.bashrc`, NOTE = '# Shell of the desktop, added by aestheticFedora42-theme and removed by "aesthetic remove".', LINE = '[[ ! -r ~/.config/aesthetic/bash/bashrc ]] || source ~/.config/aesthetic/bash/bashrc';
function shell(r) {
    const t = exists(BASHRC) ? text(BASHRC) : null; if (t?.split('\n').includes(LINE)) return;
    r.bashrc = t === null ? 'created' : t && !t.endsWith('\n') ? 'added, new line' : 'added'; save(r);
    write(BASHRC, `${t ?? ''}${t && !t.endsWith('\n') ? '\n' : ''}${NOTE}\n${LINE}\n`);
}
function unshell(r) {
    if (!exists(BASHRC)) return;
    const t = text(BASHRC); let n = t.replace(`${NOTE}\n`, '').replace(`${LINE}\n`, ''); if (n === t) return;
    if (r.bashrc === 'added, new line' && t.endsWith(`${LINE}\n`)) n = n.slice(0, -1);
    if (r.bashrc === 'created' && !n) GLib.unlink(BASHRC); else write(BASHRC, n);
}

/** The list of extensions. The one of the school, or of the system, is not written again as if someone had chosen it. */
export function setList(s, l) {
    if (s.get_default_value('enabled-extensions').equal(new GLib.Variant('as', l))) s.reset('enabled-extensions');
    else if (!s.set_strv('enabled-extensions', l)) throw new Error('GNOME refuses to change the list of extensions');
}
/** Settings of one schema, including those that come with an extension. null when this GNOME does not have it. */
function settings(id) {
    const base = Gio.SettingsSchemaSource.get_default(), dir = [`${DATA}/gnome-shell/extensions/${USER_THEME}/schemas`, `/usr/share/gnome-shell/extensions/${USER_THEME}/schemas`].find(d => exists(`${d}/gschemas.compiled`));
    const schema = base.lookup(id, true) ?? (dir ? Gio.SettingsSchemaSource.new_from_directory(dir, base, false).lookup(id, false) : null);
    return schema && new Gio.Settings({settings_schema: schema});
}
function wanted(shellSettings) {
    const apps = shellSettings.get_strv('favorite-apps'), there = PINNED.filter(a => GioUnix.DesktopAppInfo.new(a) || apps.includes(a));
    return [...SETTINGS, ['org.gnome.shell', 'favorite-apps', JSON.stringify([...there, ...apps.filter(a => !there.includes(a) && !(a === 'org.gnome.Ptyxis.desktop' && there.includes(GHOSTTY)))])]];
}
/** Turns everything on. A setting changed by hand since then is left alone. */
export function apply() {
    const r = read(), s = settings('org.gnome.shell');
    for (const [id, key, ours] of wanted(s)) {
        const g = settings(id); if (!g?.settings_schema.has_key(key) || r.settings.some(([i, k]) => i === id && k === key)) continue;
        const v = GLib.Variant.parse(g.settings_schema.get_key(key).get_value_type(), ours, null, null);
        r.settings.push([id, key, g.get_user_value(key)?.print(true) ?? null, v.print(true)]); save(r);
        if (!g.get_value(key).equal(v) && g.is_writable(key)) g.set_value(key, v); // the school already sets some, and locks others
    }
    const l = s.get_strv('enabled-extensions'), more = COMPANIONS.filter(u => !l.includes(u) && [DATA, '/usr/share'].some(d => exists(`${d}/gnome-shell/extensions/${u}`)));
    r.enabled.push(...more);
    if (more.includes(TILING)) {
        const before = TAKEN.map(([id, key, theirs]) => [id, key, settings(id).get_user_value(key)?.print(true) ?? null, theirs]);
        r.settings.push(...before); r.taken ??= before.filter(([, , v]) => v === null).map(([id, key]) => [id, key]);
    }
    save(r);
    const off = s.get_strv('disabled-extensions'), on = off.filter(u => !more.includes(u)); if (on.length < off.length) s.set_strv('disabled-extensions', on);
    if (more.length) setList(s, [...l, ...more]);
    Gio.Settings.sync();
}
/** GNOME as it was. The files stay. */
export function restore() {
    const r = read(), s = settings('org.gnome.shell');
    for (const [id, key, before, ours] of r.settings) {
        const g = settings(id); if (!g?.settings_schema.has_key(key) || g.get_value(key).print(true) !== ours || !g.is_writable(key)) continue;
        if (before === null) g.reset(key); else g.set_value(key, GLib.Variant.parse(null, before, null, null));
    }
    if (r.enabled.length) setList(s, s.get_strv('enabled-extensions').filter(u => !r.enabled.includes(u)));
    r.settings = []; r.enabled = []; save(r); Gio.Settings.sync();
}
/** Takes out the files, after restore(). */
export function takeDown() {
    const r = read(); unshell(r);
    for (const d of r.files) if (exists(`${d}/schemas/gschemas.compiled`)) { // the settings of the extensions go with them
        const source = Gio.SettingsSchemaSource.new_from_directory(`${d}/schemas`, null, false), [ids] = source.list_schemas(false);
        for (const id of ids) { const g = new Gio.Settings({settings_schema: source.lookup(id, false)}); for (const k of g.settings_schema.list_keys()) if (g.get_user_value(k)) g.reset(k); }
    }
    for (const [id, key] of r.taken ?? []) { const g = settings(id); if (g?.get_user_value(key)?.equal(g.get_default_value(key))) g.reset(key); } // Tiling Shell writes the usual value where there was none
    Gio.Settings.sync(); if (r.files.length) run('rm', '-rf', ...r.files); GLib.unlink(RECORD);
}
