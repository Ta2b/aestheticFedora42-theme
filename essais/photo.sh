#!/bin/bash
# photo de l'écran d'essai. usage : photo.sh dossier fichier.png [x y largeur hauteur]
if [ -n "$3" ]; then M=screenshot_area_finish; A="s.screenshot_area($3, $4, $5, $6, f, fin)"; else M=screenshot_finish; A="s.screenshot(false, f, fin)"; fi
"$(dirname "$0")/eval.sh" "$1" "
const {default: Shell} = await import('gi://Shell');
const s = new Shell.Screenshot(), f = Gio.File.new_for_path('$2').replace(null, false, 0, null);
await new Promise((ok, ko) => { const fin = (o, r) => { try { ok(o.$M(r)) } catch (e) { ko(e) } };
$A; });
f.close(null); return '$2'"
