#!/bin/bash
# lance le fond dans le GNOME d'essai, sans l'extension. usage : lance-fond.sh dossier intel|nvidia identifiant
ICI=$(cd "$(dirname "$0")" && pwd); I=/usr/share/vulkan/icd.d
P=${COEUR:-$(realpath "$ICI/../bureau-coeur")}; N=${FONDS:-$(realpath "$ICI/../donnees")}
rm -f "$1/fond.txt" # sinon le nouveau texte se mêle à l'ancien
"$ICI/eval.sh" "$1" "
const {default: Meta} = await import('gi://Meta');
globalThis.fondP?.force_exit();
const l = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDERR_MERGE});
l.set_stdout_file_path('$1/fond.txt');
l.setenv('BUREAU_DONNEES', '$N', true); l.setenv('BUREAU_BILAN', '1', true); l.setenv('VK_DRIVER_FILES', '$I/${2}_icd.x86_64.json', true);
const c = Meta.WaylandClient.new_subprocess(global.context, l, ['$P']);
globalThis.fondP = c.get_subprocess(); globalThis.fondC = c;
if (globalThis.fondS) global.display.disconnect(globalThis.fondS);
globalThis.fondS = global.display.connect('window-created', (_, w) => { if (!c.owns_window(w)) return; w.set_type(Meta.WindowType.DESKTOP); w.hide_from_window_list(); w.move_frame(true, 0, 0); });
globalThis.fondE = fondP.get_stdin_pipe();
globalThis.fondDis = o => fondE.write_all(new TextEncoder().encode(JSON.stringify(o) + '\n'), null);
fondDis({o: 'fond', id: '$3', x: .5, y: .5});
return Number(fondP.get_identifier());"
