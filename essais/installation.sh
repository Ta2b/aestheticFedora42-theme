#!/bin/bash
# essaie le script d'installation de bout en bout, dans un dossier personnel d'essai. usage : installation.sh dossier [extensions déjà là...]
ICI=$(cd "$(dirname "$0")" && pwd); D=$1; shift; export NU=1
b() { env -u XDG_CONFIG_HOME -u XDG_DATA_HOME HOME="$D/home" XDG_RUNTIME_DIR="$D/run" DBUS_SESSION_BUS_ADDRESS="$(cat "$D/bus")" GSETTINGS_BACKEND=keyfile "$@"; }
liste() { "$ICI/eval.sh" "$D" "return [global.settings.get_strv('enabled-extensions').map(u => u.split('@')[0]).join(' '), Main.extensionManager.lookup('bureau@ta2b')?.state ?? 'absent', Main.layoutManager.panelBox.visible]"; }
"$ICI/ouvre.sh" "$D" 2560x1440@60 1.25 "$@"
sleep 3 # les réglages d'essai tiennent dans un seul fichier : attendre que les extensions aient fini d'y écrire
cp "$D/config/glib-2.0/settings/keyfile" "$D/avant"
echo "1. installation"; b "$ICI/../install.sh"; b "$D/home/.local/bin/bureau" etat; liste
echo "2. nouvelle session"; GARDE=1 "$ICI/ouvre.sh" "$D" 2560x1440@60 1.25; sleep 2; liste; "$ICI/photo.sh" "$D" "$D/installe.png"
b "$D/home/.local/bin/bureau" etat; du -sh "$D/data/gnome-shell/extensions/bureau@ta2b"
echo "3. revenir au GNOME habituel, depuis le lanceur"; "$ICI/b.sh" "$D" "b.quitte(); return 1"; sleep 2; liste
echo "4. relance"; b "$D/home/.local/bin/bureau" active; sleep 2; liste
echo "5. retrait"; b "$D/home/.local/bin/bureau" retire; sleep 1; liste
echo "reste :"; find "$D/home/" "$D/data" "$D/config" -follow -iname "*bureau*" -not -path "*essai@bureau*" 2>/dev/null; diff <(grep enabled "$D/avant" | tr -d ' ') <(grep enabled "$D/config/glib-2.0/settings/keyfile" | tr -d ' ') && echo "liste des extensions identique à celle du départ"
