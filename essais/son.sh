#!/bin/bash
# serveur de son sans matériel pour le GNOME d'essai. usage : son.sh dossier
D=$1; export XDG_RUNTIME_DIR=$D/run XDG_CONFIG_HOME=$D/config XDG_STATE_HOME=$D/state XDG_DATA_HOME=$D/data DBUS_SESSION_BUS_ADDRESS=$(cat "$D/bus") DBUS_SYSTEM_BUS_ADDRESS=$(cat "$D/bus")
setsid pipewire >"$D/pw.txt" 2>&1 & sleep .4; setsid wireplumber >"$D/wp.txt" 2>&1 & sleep .8; setsid pipewire-pulse >"$D/pp.txt" 2>&1 & sleep .8; wpctl status | sed -n '/Audio/,/Video/p'
