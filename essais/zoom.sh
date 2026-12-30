#!/bin/bash
# photo d'un morceau d'écran agrandi. usage : zoom.sh dossier sortie.png x y l h facteur
"$(dirname "$0")/photo.sh" "$1" "$2" "$3" "$4" "$5" "$6" >/dev/null && ffmpeg -v error -y -i "$2" -vf "scale=iw*$7:ih*$7:flags=neighbor" "$2.png" && mv "$2.png" "$2"
