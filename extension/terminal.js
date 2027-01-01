// Ghostty and the shell in the colors of the current style. "aesthetic terminal on" creates the folder below, and the extension keeps it up to date.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {PALETTES, mix} from './palettes.js';

export const FOLDER = GLib.build_filenamev([GLib.get_user_config_dir(), 'aesthetic', 'terminal']);
export const THEME = `${FOLDER}/ghostty`;
const HERE = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const RADIUS = 16, FONT = 'JetBrains Mono';

/** What the prompts of shell/*.toml call each color. In Ghostty they are the numbers 17 to 25, which have no usual meaning: lines already on screen follow a change of style too. */
const named = t => ({pill: t.on, ink: t.onf, soft: t.sf2, accent: t.ac, muted: t.mut, band1: t.c[0], band2: t.c[1], band3: t.c[2], band4: t.c[3], line: t.ln});
const prompt = (style, value) => `${read(`${HERE}/shell/${style}.toml`)}\n[palettes.desktop]\n${[...Object.entries(named(PALETTES[style])).map(([k, c], i) => [k, value(c, i)]), ['error', value(PALETTES[style].ansi[1], -16)]].map(([k, v]) => `${k} = '${v}'\n`).join('')}`;
/** Whoever has another login shell still gets the one of the desktop, in Ghostty only. */
const BASH = GLib.build_filenamev([GLib.get_user_config_dir(), 'aesthetic', 'bash', 'bashrc']);
const command = () => (GLib.file_test(BASH, GLib.FileTest.EXISTS) && !/\/bash$/.test(GLib.getenv('SHELL') ?? '') ? 'command = bash\n' : '');

const theme = t => `# Made by aestheticFedora42-theme at every change of style: do not edit. Your own settings go in Ghostty's configuration file, and win over these.
background = ${t.sf}
foreground = ${t.fg}
${[...t.ansi, null, ...Object.values(named(t))].map((c, i) => (c ? `palette = ${i}=${c}\n` : '')).join('')}palette-generate = true
cursor-color = ${t.ac}
cursor-text = ${t.sf}
cursor-style = bar
cursor-style-blink = false
adjust-cursor-thickness = 1
shell-integration-features = no-cursor
selection-background = ${t.on}
selection-foreground = ${t.onf}
search-background = ${t.sf2}
search-foreground = ${t.fg}
search-selected-background = ${t.ac}
search-selected-foreground = ${t.onf}
split-divider-color = ${t.ln}
unfocused-split-opacity = .6
background-opacity = ${t.glass}
font-family = ${FONT}
font-size = 12
adjust-cell-height = 12%
window-padding-x = 18
window-padding-y = 14
window-padding-balance = true
window-width = 104
window-height = 28
window-theme = ghostty
window-titlebar-background = ${t.sf}
window-titlebar-foreground = ${t.fg}
window-title-font-family = ${t.font}
gtk-toolbar-style = flat
gtk-custom-css = ${FOLDER}/window.css
app-notifications = no-config-reload
env = STARSHIP_CONFIG=${FOLDER}/starship.toml
env = BAT_THEME=ansi
${command()}`;
/** The window looks like the panels of the desktop: same outline, same round corners, and a title bar in one piece with the text. */
const css = t => `:root { --accent-bg-color: ${t.on}; --accent-fg-color: ${t.onf}; --accent-color: ${t.ac}; }
window { font-family: "${t.font}"; }
window.csd:not(.maximized):not(.fullscreen):not(.tiled) { border-radius: ${RADIUS}px; outline: ${t.lw}px solid ${t.ln}; outline-offset: -${t.lw}px; }
window.csd:not(.maximized):not(.fullscreen):not(.tiled):backdrop { outline-color: ${mix(t.sf, t.ln, .45)}; }
headerbar, headerbar:backdrop { background: none; box-shadow: none; color: ${t.fg}; }
headerbar button, headerbar menubutton { color: ${t.mut}; }
headerbar button:hover { color: ${t.fg}; background-color: ${t.sf2}; }
headerbar windowcontrols > button > image, headerbar windowcontrols > button:hover > image { background: none; }
headerbar separator { opacity: 0; }
tabbar tab { color: ${t.mut}; font-weight: 600; }
tabbar tab:selected { color: ${t.fg}; background-color: ${t.sf2}; }
`;

const read = f => { try { return new TextDecoder().decode(GLib.file_get_contents(f)[1]); } catch { return ''; } };
const write = (f, text) => {
    const file = Gio.File.new_for_path(f), flags = Gio.FileCreateFlags.NONE;
    if (text) file.replace_contents(new TextEncoder().encode(text), null, false, flags, null); else file.replace(null, false, flags, null).close(null); // GJS refuses empty contents
};
export const isOn = () => GLib.file_test(FOLDER, GLib.FileTest.IS_DIR);
/** Writes the files of a style, then asks the open terminals to read them again. */
export function dress(style) {
    GLib.mkdir_with_parents(FOLDER, 0o755);
    const t = PALETTES[style], files = Object.entries({
        'window.css': css(t), ghostty: theme(t), style: `${style}\n`, 'colors.bash': read(`${HERE}/shell/colors.bash`),
        'starship.toml': prompt(style, (_, i) => 17 + i), 'starship-rgb.toml': prompt(style, c => c),
    }).map(([f, text]) => [`${FOLDER}/${f}`, text]).filter(([f, text]) => read(f) !== text);
    if (!files.length) return Promise.resolve();
    files.forEach(([f, text]) => write(f, text));
    return reload();
}
/** Ghostty reads its configuration again on SIGUSR2. Versions that do not know the signal would close: they are skipped. */
const RELOAD = `for p in $(pgrep -u "$(id -u)" -x ghostty); do c=$(sed -n 's/^SigCgt:[[:space:]]*//p' "/proc/$p/status"); [ -n "$c" ] && [ $((0x\${c#????????????} & 0x800)) -ne 0 ] && kill -USR2 "$p"; done`;
export function reload() {
    return new Promise(done => { const p = Gio.Subprocess.new(['sh', '-c', RELOAD], Gio.SubprocessFlags.STDERR_SILENCE); p.wait_async(null, (_, r) => { p.wait_finish(r); done(); }); });
}

const CONFIG = GLib.build_filenamev([GLib.get_user_config_dir(), 'ghostty', 'config.ghostty']), OLD = GLib.build_filenamev([GLib.get_user_config_dir(), 'ghostty', 'config']);
const CREATED = `${FOLDER}/created`; // the configuration file, when Ghostty had none
const LINE = `theme = ${THEME}`, NOTE = '# Colors of the desktop, added by "aesthetic terminal on" and removed by "aesthetic terminal off".';
const without = text => text.split('\n').filter(l => l !== LINE && l !== NOTE).join('\n');
/** Ghostty wears the icon of GNOME's own terminal, the one of this PC. GNOME looks in the home folder first: a link there is enough, in every size Ghostty has. */
const ICONS = GLib.build_filenamev([GLib.get_user_data_dir(), 'icons', 'hicolor']), GNOME = ['org.gnome.Ptyxis.svg', 'org.gnome.Terminal.svg', 'org.gnome.Console.svg'];
const LINKS = ['scalable', ...[16, 32, 128, 256, 512, 1024].flatMap(n => [`${n}x${n}`, `${n}x${n}@2`])].map(d => `${ICONS}/${d}/apps/com.mitchellh.ghostty.svg`);
const isLink = f => GLib.file_test(f, GLib.FileTest.IS_SYMLINK), isOurs = f => isLink(f) && GNOME.includes(GLib.path_get_basename(GLib.file_read_link(f)));
/** Programs look for new icons only when the date of this folder changes. */
function iconsChanged() {
    const d = Gio.File.new_for_path(ICONS), k = Gio.FILE_ATTRIBUTE_TIME_MODIFIED, last = d.query_info(k, Gio.FileQueryInfoFlags.NONE, null).get_attribute_uint64(k);
    d.set_attribute_uint64(k, Math.max(Math.floor(Date.now() / 1000), last + 1), Gio.FileQueryInfoFlags.NONE, null);
}
function showIcon() {
    const icon = GNOME.flatMap(n => GLib.get_system_data_dirs().map(d => GLib.build_filenamev([d, 'icons', 'hicolor', 'scalable', 'apps', n]))).find(f => GLib.file_test(f, GLib.FileTest.EXISTS));
    const missing = icon ? LINKS.filter(f => !isLink(f) && !GLib.file_test(f, GLib.FileTest.EXISTS)) : []; if (!missing.length) return;
    for (const f of missing) { GLib.mkdir_with_parents(GLib.path_get_dirname(f), 0o755); Gio.File.new_for_path(f).make_symbolic_link(icon, null); }
    iconsChanged();
}
function hideIcon() {
    const ours = LINKS.filter(isOurs); if (!ours.length) return;
    for (const f of ours) { const d = GLib.path_get_dirname(f); GLib.unlink(f); if (GLib.rmdir(d) === 0) GLib.rmdir(GLib.path_get_dirname(d)); } // a folder that holds something else stays
    iconsChanged();
}

/** One line in Ghostty's own configuration points to our theme. Everything else in it stays as it was, and wins over the theme. */
export function turnOn(style) {
    const file = !GLib.file_test(CONFIG, GLib.FileTest.EXISTS) && GLib.file_test(OLD, GLib.FileTest.EXISTS) ? OLD : CONFIG, before = read(file), text = without(before);
    GLib.mkdir_with_parents(GLib.path_get_dirname(file), 0o755); dress(style); showIcon(); if (!GLib.file_test(file, GLib.FileTest.EXISTS)) write(CREATED, `${file}\n`);
    write(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${NOTE}\n${LINE}\n`);
    return reload();
}
export function turnOff() {
    hideIcon();
    for (const f of [CONFIG, OLD]) { const t = read(f), n = without(t); if (n !== t) { if (!n && read(CREATED).trim() === f) { GLib.unlink(f); GLib.rmdir(GLib.path_get_dirname(f)); } else write(f, n); } }
    return reload();
}
