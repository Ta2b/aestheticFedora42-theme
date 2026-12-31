#!/bin/bash
# follows a window frame by frame while it is maximized, minimized, brought back, restored, and opened maximized: it must move only once. usage: motion.sh folder extension-folder...
HERE=$(cd "$(dirname "$0")" && pwd); D=${1:?which folder?}; shift
"$HERE/open.sh" "$D" 1920x1080@60 1 "$@"; sleep 1; "$HERE/window.sh" "$D" test.a Alpha & sleep 1.5
run() { "$HERE/ext.sh" "$D" "$(cat "$HERE/motion.js") $1" | python3 -c 'import json, sys; v = json.loads(sys.stdin.read()); print("\n".join(v))'; }
echo "== maximize"; run "return record('Alpha', 700, () => win('Alpha').maximize())"
echo "== minimize"; run "return record('Alpha', 900, () => win('Alpha').minimize())"
echo "== back"; run "return record('Alpha', 700, () => win('Alpha').unminimize())"
echo "== other workspace and back"; run "const go = i => global.workspace_manager.get_workspace_by_index(i).activate(global.get_current_time()); go(1); await sleep(700); return record('Alpha', 700, () => go(0))"
echo "== restore"; run "const l = await record('Alpha', 700, () => win('Alpha').unmaximize()); win('Alpha').delete(0); await sleep(500); return l"
echo "== opened maximized"; (sleep .3; exec "$HERE/window.sh" "$D" test.b Beta max) & run "return record('Beta', 2000, () => {})"
kill "$(cat "$D/pid")"
