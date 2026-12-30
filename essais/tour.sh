#!/bin/bash
# tour des vues dans le GNOME d'essai déjà lancé. usage : tour.sh dossier préfixe-des-photos
ICI=$(cd "$(dirname "$0")" && pwd); D=$1; P=$2; b() { "$ICI/b.sh" "$D" "$1" >/dev/null; }; f() { "$ICI/photo.sh" "$D" "$P-$1.png" >/dev/null; }
b "e.ferme(); e.encoche('idle'); await dort(700)"; f repos
b "e.bascule('launch'); await dort(700)"; f lanceur
b "e.bascule('dash'); await dort(700)"; f tableau
b "e.bascule('cc'); await dort(700)"; f centre
b "e.ferme(); const t=[...b.barre.taches.values()].find(t => t.ouverte); b.barre.menu.ouvre(t); await dort(400)"; f menu
b "b.barre.menu.ferme(); const w = global.get_window_actors().map(a => a.meta_window).filter(w => !w.skip_taskbar); w[0].maximize(); await dort(1300)"; f max
b "e.bascule('cc'); await dort(500)"; f maxcentre
b "e.ferme(); const w = global.get_window_actors().map(a => a.meta_window).filter(w => !w.skip_taskbar); w[0].unmaximize(); await dort(1000)"
