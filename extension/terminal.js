// Ghostty in the colors of the current style. "aesthetic terminal on" creates the folder below, and the extension keeps it up to date.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {PALETTES, mix} from './palettes.js';

export const FOLDER = GLib.build_filenamev([GLib.get_user_config_dir(), 'aesthetic', 'terminal']);
export const THEME = `${FOLDER}/ghostty`;
const HERE = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const RADIUS = 16, FONT = 'JetBrains Mono';

/** Colors 17 to 21 have no usual meaning: the prompt uses them, so that lines already on screen follow a change of style too. */
const theme = t => `# Made by aestheticFedora42-theme at every change of style: do not edit. Your own settings go in Ghostty's configuration file, and win over these.
background = ${t.sf}
foreground = ${t.fg}
${[...t.ansi, null, t.on, t.onf, t.sf2, t.ac, t.mut].map((c, i) => (c ? `palette = ${i}=${c}\n` : '')).join('')}palette-generate = true
cursor-color = ${t.ac}
cursor-text = ${t.sf}
cursor-style-blink = false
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
env = STARSHIP_CONFIG=${HERE}/starship.toml
env = BAT_THEME=ansi
env = FZF_DEFAULT_OPTS=--color=16,pointer:20,marker:20,prompt:20,hl:20,hl+:20,fg+:21,bg+:19,border:21 --pointer=❯ --marker=• --prompt="❯ "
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
    const files = [[`${FOLDER}/window.css`, css(PALETTES[style])], [THEME, theme(PALETTES[style])]].filter(([f, text]) => read(f) !== text);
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
