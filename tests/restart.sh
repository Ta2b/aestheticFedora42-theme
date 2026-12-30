#!/bin/bash
# restarts the test GNOME with the extension and a few windows. usage: restart.sh folder extension-folder [style] [pos]
HERE=$(cd "$(dirname "$0")" && pwd); D=$1
"$HERE/open.sh" "$D" 2560x1440@60 1.25 "$2"
"$HERE/ext.sh" "$D" "e.set('style', '${3:-ink}'); e.set('pos', '${4:-bottom}'); return 1" >/dev/null
"$HERE/window.sh" "$D" org.mozilla.firefox "Project home page" & "$HERE/window.sh" "$D" org.gnome.Ptyxis "Terminal" & "$HERE/window.sh" "$D" org.gnome.TextEditor "Project notes, a title long enough to be cut short" &
sleep 4
grep -E "JS ERROR|Aesthetic|aesthetic@|st_|St-|Clutter-" "$D/journal" | sort | uniq -c | head -20
