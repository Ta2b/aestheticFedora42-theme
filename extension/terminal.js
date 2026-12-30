// Ghostty and the shell in the colors of the current style. "aesthetic terminal on" creates the folder below, and the extension keeps it up to date.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {PALETTES, mix} from './palettes.js';

export const FOLDER = GLib.build_filenamev([GLib.get_user_config_dir(), 'aesthetic', 'terminal']);
export const THEME = `${FOLDER}/ghostty`;
const HERE = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const RADIUS = 16, FONT = 'JetBrains Mono';

/** What the prompts of shell/*.toml call each color. In Ghostty they are the numbers 17 to 25, which have no usual meaning: lines already on screen follow a change of style too. */
const named = t => ({pill: t.on, ink: t.onf, soft: t.sf2, accent: t.ac, muted: t.mut, band1: t.c[0], band2: t.c[1], band3: t.c[2], band4: t.c[3]});
const prompt = (style, value) => `${read(`${HERE}/shell/${style}.toml`)}\n[palettes.desktop]\n${[...Object.entries(named(PALETTES[style])).map(([k, c], i) => [k, value(c, i)]), ['error', value(PALETTES[style].ansi[1], -16)]].map(([k, v]) => `${k} = '${v}'\n`).join('')}`;
/** The line of the prompt has its own cursor: a block of ink, a thick stripe, a thin ray. */
const CURSOR = {ink: ['block', 1], bands: ['bar', 3], sky: ['bar', 1]};

const theme = (t, [cursor, thickness]) => `# Made by aestheticFedora42-theme at every change of style: do not edit. Your own settings go in Ghostty's configuration file, and win over these.
background = ${t.sf}
foreground = ${t.fg}
${[...t.ansi, null, ...Object.values(named(t))].map((c, i) => (c ? `palette = ${i}=${c}\n` : '')).join('')}palette-generate = true
cursor-color = ${t.ac}
cursor-text = ${t.sf}
cursor-style = ${cursor}
cursor-style-blink = false
adjust-cursor-thickness = ${thickness}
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
`;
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
const write = (f, text) => Gio.File.new_for_path(f).replace_contents(new TextEncoder().encode(text), null, false, Gio.FileCreateFlags.NONE, null);
export const isOn = () => GLib.file_test(FOLDER, GLib.FileTest.IS_DIR);
/** Writes the files of a style, then asks the open terminals to read them again. */
export function dress(style) {
    GLib.mkdir_with_parents(FOLDER, 0o755);
    const t = PALETTES[style], files = Object.entries({
        'window.css': css(t), ghostty: theme(t, CURSOR[style]), style: `${style}\n`, 'colors.bash': read(`${HERE}/shell/colors.bash`),
        'starship.toml': prompt(style, (_, i) => 17 + i), 'starship-rgb.toml': prompt(style, c => c),
    }).map(([f, text]) => [`${FOLDER}/${f}`, text]).filter(([f, text]) => read(f) !== text);
    if (!files.length) return Promise.resolve();
    files.forEach(([f, text]) => write(f, text));
    return reload();
}
/** Ghostty reads its configuration again on SIGUSR2. Versions that do not know the signal would close: they are skipped. */
const RELOAD = `for p in $(pgrep -u "$(id -u)" -x ghostty); do c=$(sed -n 's/^SigCgt:[[:space:]]*//p' "/proc/$p/status"); [ $((0x\${c#????????????} & 0x800)) -eq 0 ] || kill -USR2 "$p"; done`;
export function reload() {
    return new Promise(done => { const p = Gio.Subprocess.new(['sh', '-c', RELOAD], Gio.SubprocessFlags.STDERR_SILENCE); p.wait_async(null, (_, r) => { p.wait_finish(r); done(); }); });
}

const CONFIG = GLib.build_filenamev([GLib.get_user_config_dir(), 'ghostty', 'config.ghostty']), OLD = GLib.build_filenamev([GLib.get_user_config_dir(), 'ghostty', 'config']);
const LINE = `theme = ${THEME}`, NOTE = '# Colors of the desktop, added by "aesthetic terminal on" and removed by "aesthetic terminal off".';
const without = text => text.split('\n').filter(l => l !== LINE && l !== NOTE).join('\n');
/** One line in Ghostty's own configuration points to our theme. Everything else in it stays as it was, and wins over the theme. */
export function turnOn(style) {
    const file = !GLib.file_test(CONFIG, GLib.FileTest.EXISTS) && GLib.file_test(OLD, GLib.FileTest.EXISTS) ? OLD : CONFIG, before = read(file), text = without(before);
    GLib.mkdir_with_parents(GLib.path_get_dirname(file), 0o755); dress(style);
    write(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${NOTE}\n${LINE}\n`);
    return reload();
}
export function turnOff() {
    for (const f of [CONFIG, OLD]) { const t = read(f), n = without(t); if (n !== t) write(f, n); }
    return reload();
}
