#!/bin/bash
# opens the test GNOME and waits until it answers. usage: open.sh folder size scale [extensions...]
HERE=$(cd "$(dirname "$0")" && pwd); D=${1:?which folder?}; S=${3:-1.25}
[ -f "$D/pid" ] && kill "$(cat "$D/pid")" 2>/dev/null && sleep 1
setsid "$HERE/gnome.sh" "$@" >/dev/null 2>"$D.err" &
for _ in $(seq 60); do sleep .25; "$HERE/eval.py" "$D" 'return 1' 2>/dev/null | grep -q '^1$' && break; done
export DBUS_SESSION_BUS_ADDRESS=$(cat "$D/bus")
M=$(gdctl show | grep -oE 'Meta-[0-9]+' | head -1)
[ "$S" = 1 ] || gdctl set --logical-monitor --primary --scale "$S" --monitor "$M" >/dev/null
