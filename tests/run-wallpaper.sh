#!/bin/bash
# runs the wallpaper in the test GNOME, without the extension. usage: run-wallpaper.sh folder intel|nvidia id
HERE=$(cd "$(dirname "$0")" && pwd); I=/usr/share/vulkan/icd.d
P=${ENGINE:-$(realpath "$HERE/../aesthetic-engine")}; A=${ASSETS:-$(realpath "$HERE/../assets")}
rm -f "$1/wallpaper.txt" # otherwise the new text mixes with the old one
"$HERE/eval.py" "$1" "
const {default: Meta} = await import('gi://Meta');
globalThis.wpProcess?.force_exit();
const l = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDERR_MERGE});
l.set_stdout_file_path('$1/wallpaper.txt');
l.setenv('AESTHETIC_ASSETS', '$A', true); l.setenv('AESTHETIC_REPORT', '1', true); l.setenv('VK_DRIVER_FILES', '$I/${2}_icd.x86_64.json', true);
const c = Meta.WaylandClient.new_subprocess(global.context, l, ['$P']);
globalThis.wpProcess = c.get_subprocess(); globalThis.wpClient = c;
if (globalThis.wpSignal) global.display.disconnect(globalThis.wpSignal);
globalThis.wpSignal = global.display.connect('window-created', (_, w) => { if (!c.owns_window(w)) return; w.set_type(Meta.WindowType.DESKTOP); w.hide_from_window_list(); w.move_frame(true, 0, 0); });
globalThis.wpInput = wpProcess.get_stdin_pipe();
globalThis.wpSend = o => wpInput.write_all(new TextEncoder().encode(JSON.stringify(o) + '\n'), null);
wpSend({o: 'wallpaper', id: '$3', x: .5, y: .5});
return Number(wpProcess.get_identifier());"
