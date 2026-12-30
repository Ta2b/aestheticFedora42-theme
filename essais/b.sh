#!/bin/bash
# parle à l'extension dans le GNOME d'essai : « b » est le Bureau, « e » son état. usage : b.sh dossier 'code'
"$(dirname "$0")/eval.sh" "$1" "const b = Main.extensionManager.lookup('bureau@ta2b').stateObj.b, e = b.etat, dort = ms => new Promise(f => GLib.timeout_add(0, ms, () => { f(); return false; })); $2"
