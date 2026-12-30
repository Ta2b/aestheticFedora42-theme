#!/bin/bash
# talks to the extension in the test GNOME: "b" is the desktop, "e" its state. usage: ext.sh folder 'code'
"$(dirname "$0")/eval.py" "$1" "const b = Main.extensionManager.lookup('aesthetic@ta2b').stateObj.b, e = b.state, sleep = ms => new Promise(f => GLib.timeout_add(0, ms, () => { f(); return false; })); $2"
