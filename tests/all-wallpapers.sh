#!/bin/bash
# takes a picture of every wallpaper, frozen at the same instant. usage: ENGINE=program all-wallpapers.sh folder output
HERE=$(cd "$(dirname "$0")" && pwd); mkdir -p "$2"
"$HERE/open.sh" "$1" 1280x720@60 1; "$HERE/eval.py" "$1" 'Main.layoutManager.panelBox.hide(); Main.messageTray.hide(); return 1' >/dev/null
"$HERE/run-wallpaper.sh" "$1" nvidia none >/dev/null; "$HERE/eval.py" "$1" "wpSend({o:'animated', v:false}); return 1" >/dev/null; sleep .5
for f in $(python3 -I -c 'import json,sys; print(*json.load(open(sys.argv[1]))["wallpapers"])' "$HERE/../assets/wallpapers.json"); do
  "$HERE/eval.py" "$1" "wpSend({o:'wallpaper', id:'$f', x:.5, y:.5}); return 1" >/dev/null; sleep 2; "$HERE/screenshot.sh" "$1" "$2/$f.png" >/dev/null
done
kill "$(cat "$1/pid")"; echo done
