#!/bin/bash
# ouvre une fenêtre dans le GNOME d'essai. usage : fenetre.sh dossier identifiant titre [max]
ICI=$(cd "$(dirname "$0")" && pwd); D=$1; shift
export XDG_RUNTIME_DIR=$D/run WAYLAND_DISPLAY=essai DBUS_SESSION_BUS_ADDRESS=$(cat "$D/bus") GDK_BACKEND=wayland GSK_RENDERER=cairo XDG_CONFIG_HOME=$D/config XDG_DATA_HOME=$D/data XDG_CACHE_HOME=$D/cache GSETTINGS_BACKEND=keyfile
unset DISPLAY; exec setsid gjs -m "$ICI/fenetre.js" "$@" >"$D/fenetre.txt" 2>&1
