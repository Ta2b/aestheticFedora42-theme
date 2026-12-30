#!/bin/bash
# relance le GNOME d'essai avec l'extension et deux fenêtres. usage : relance.sh dossier dossier-extension [style] [pos]
ICI=$(cd "$(dirname "$0")" && pwd); D=$1
"$ICI/ouvre.sh" "$D" 2560x1440@60 1.25 "$2"
"$ICI/b.sh" "$D" "e.regle('style', '${3:-encre}'); e.regle('pos', '${4:-bottom}'); return 1" >/dev/null
"$ICI/fenetre.sh" "$D" org.mozilla.firefox "Accueil du projet" & "$ICI/fenetre.sh" "$D" org.gnome.Ptyxis "Terminal" & "$ICI/fenetre.sh" "$D" org.gnome.TextEditor "Notes de projet, un titre assez long pour être coupé" &
sleep 4
grep -E "JS ERROR|Bureau|bureau@|st_|St-|Clutter-" "$D/journal" | sort | uniq -c | head -20
