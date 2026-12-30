#!/bin/bash
# ouvre le GNOME d'essai et attend qu'il réponde. usage : ouvre.sh dossier taille échelle [extensions...]
ICI=$(cd "$(dirname "$0")" && pwd); D=$1; S=${3:-1.25}
[ -f "$D/pid" ] && kill "$(cat "$D/pid")" 2>/dev/null && sleep 1
setsid "$ICI/gnome.sh" "$@" >/dev/null 2>"$D.err" &
for _ in $(seq 60); do sleep .25; "$ICI/eval.sh" "$D" 'return 1' 2>/dev/null | grep -q '^1$' && break; done
export DBUS_SESSION_BUS_ADDRESS=$(cat "$D/bus")
M=$(gdctl show | grep -oE 'Meta-[0-9]+' | head -1)
[ "$S" = 1 ] || gdctl set --logical-monitor --primary --scale "$S" --monitor "$M" >/dev/null
