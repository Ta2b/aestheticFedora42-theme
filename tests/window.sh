#!/bin/bash
# opens a window in the test GNOME. usage: window.sh folder id title [max]
HERE=$(cd "$(dirname "$0")" && pwd); D=$1; shift
export XDG_RUNTIME_DIR=$D/run WAYLAND_DISPLAY=test DBUS_SESSION_BUS_ADDRESS=$(cat "$D/bus") GDK_BACKEND=wayland GSK_RENDERER=cairo XDG_CONFIG_HOME=$D/config XDG_DATA_HOME=$D/data XDG_CACHE_HOME=$D/cache GSETTINGS_BACKEND=keyfile
unset DISPLAY; exec setsid gjs -m "$HERE/window.js" "$@" >"$D/window.txt" 2>&1
