#!/bin/bash
# photographie tous les fonds, figés au même instant. usage : COEUR=programme planche.sh dossier sortie
ICI=$(cd "$(dirname "$0")" && pwd); mkdir -p "$2"
"$ICI/ouvre.sh" "$1" 1280x720@60 1; "$ICI/eval.sh" "$1" 'Main.layoutManager.panelBox.hide(); Main.messageTray.hide(); return 1' >/dev/null
"$ICI/lance-fond.sh" "$1" nvidia aucun >/dev/null; "$ICI/eval.sh" "$1" "fondDis({o:'anime', v:false}); return 1" >/dev/null; sleep .5
for f in $(python3 -I -c 'import json,sys; print(*json.load(open(sys.argv[1]))["fonds"])' "$ICI/../donnees/fonds.json"); do
  "$ICI/eval.sh" "$1" "fondDis({o:'fond', id:'$f', x:.5, y:.5}); return 1" >/dev/null; sleep 2; "$ICI/photo.sh" "$1" "$2/$f.png" >/dev/null
done
kill "$(cat "$1/pid")"; echo fini
