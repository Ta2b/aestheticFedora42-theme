#!/bin/bash
# Ouvre un GNOME d'essai invisible et isolé : son propre bus, ses propres réglages, son propre écran virtuel.
# usage : gnome.sh dossier [taille] [échelle] [extensions...]
set -e
ICI=$(cd "$(dirname "$0")" && pwd); D=$1; T=${2:-2560x1440@60}; S=${3:-1.25}; shift 3 || true
if [ -z "$GARDE" ]; then # GARDE=1 : rouvre une session dans le même dossier, avec ce qui y a été installé
rm -rf "$D"; mkdir -p "$D"/{run,config/glib-2.0/settings,data/gnome-shell/extensions,cache,state}; chmod 700 "$D/run"
# des copies, jamais des liens : GNOME met à jour ou efface ce qu'il trouve là. Seul Bureau est lié, pour essayer le code en cours.
for e in "$ICI/essai@bureau" "$@"; do case "$e" in *bureau@ta2b) ln -s "$e" "$D/data/gnome-shell/extensions/" ;; *) cp -rL "$e" "$D/data/gnome-shell/extensions/" ;; esac; done
touch "$D/data/gnome-shell/update-check-50" # pas de recherche de mises à jour sur le réseau
L=$(cd "$D/data/gnome-shell/extensions"; for e in *; do printf "'%s'," "$e"; done)
cat > "$D/config/glib-2.0/settings/keyfile" <<K
[org/gnome/shell]
enabled-extensions=${LISTE:-[${L%,}]}
welcome-dialog-last-shown-version='99'
favorite-apps=['org.gnome.Nautilus.desktop','org.mozilla.firefox.desktop','org.gnome.Ptyxis.desktop','com.microsoft.VSCode.desktop']
[org/gnome/desktop/interface]
color-scheme='prefer-dark'
icon-theme='Papirus-Dark'
enable-hot-corners=false
[org/gnome/mutter]
experimental-features=['scale-monitor-framebuffer']
dynamic-workspaces=true
K
[ -z "$THEME" ] || { mkdir -p "$D/data/themes"; cp -rL "$THEME" "$D/data/themes/"; printf "[org/gnome/shell/extensions/user-theme]\nname='%s'\n" "$(basename "$THEME")" >> "$D/config/glib-2.0/settings/keyfile"; } # THEME=dossier : avec un thème GNOME
mkdir -p "$D/home/.local"; ln -s "$D/config" "$D/home/.config"; ln -s "$D/data" "$D/home/.local/share"
[ -n "$NU" ] || ln -s "$ICI/../polices" "$D/data/fonts"
fi
# ni logind, ni réseau, ni extinction : le vrai système reste hors de portée
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS NOTIFY_SOCKET GNOME_SETUP_DISPLAY SESSION_MANAGER XDG_SESSION_ID DESKTOP_AUTOSTART_ID
export XDG_RUNTIME_DIR="$D/run" XDG_CONFIG_HOME="$D/config" XDG_DATA_HOME="$D/data" XDG_CACHE_HOME="$D/cache" XDG_STATE_HOME="$D/state"
export HOME="$D/home" # jamais le vrai dossier personnel : rien de ce qui est essayé ici ne doit l'atteindre
if [ -z "$NU" ]; then # NU=1 : seulement ce que le script d'installation a posé
export BUREAU_DONNEES=${FONDS:-$(realpath "$ICI/../donnees")} BUREAU_COEUR=${BUREAU_COEUR:-$(realpath "$ICI/..")}
fi
export GSETTINGS_BACKEND=keyfile GIO_USE_VFS=local GIO_USE_VOLUME_MONITOR=unix NO_AT_BRIDGE=1 LANG=${LANGUE:-fr_FR.UTF-8} ESSAI=1 XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME
exec dbus-run-session --config-file="$ICI/bus.conf" -- bash -c 'export DBUS_SYSTEM_BUS_ADDRESS="$DBUS_SESSION_BUS_ADDRESS"; echo "$DBUS_SESSION_BUS_ADDRESS" > "'"$D"'/bus"; echo $$ > "'"$D"'/pid"; [ -n "$PROFILEUR" ] && export LD_PRELOAD="$PROFILEUR" PROF_DIR="'"$D"'"; exec gnome-shell --headless --no-x11 --wayland-display essai --virtual-monitor '"$T"' > "'"$D"'/journal" 2>&1'
