#!/bin/bash
# tour of the views in a running test GNOME. usage: tour.sh folder picture-prefix
HERE=$(cd "$(dirname "$0")" && pwd); D=$1; P=$2; b() { "$HERE/ext.sh" "$D" "$1" >/dev/null; }; f() { "$HERE/screenshot.sh" "$D" "$P-$1.png" >/dev/null; }
b "e.close(); e.notch('idle'); await sleep(700)"; f idle
b "e.toggle('launch'); await sleep(700)"; f launcher
b "e.toggle('dash'); await sleep(700)"; f dashboard
b "e.toggle('cc'); await sleep(700)"; f controls
b "e.close(); const t=[...b.taskbar.tasks.values()].find(t => t.isRunning); b.taskbar.menu.open(t); await sleep(400)"; f menu
b "b.taskbar.menu.close(); const w = global.get_window_actors().map(a => a.meta_window).filter(w => !w.skip_taskbar); w[0].maximize(); await sleep(1300)"; f max
b "e.toggle('cc'); await sleep(500)"; f maxcontrols
b "e.close(); const w = global.get_window_actors().map(a => a.meta_window).filter(w => !w.skip_taskbar); w[0].unmaximize(); await sleep(1000)"
