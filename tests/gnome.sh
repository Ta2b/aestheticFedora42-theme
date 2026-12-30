#!/bin/bash
# Opens an invisible, isolated test GNOME: its own bus, its own settings, its own virtual screen.
# usage: gnome.sh folder [size] [scale] [extensions...]
set -e
HERE=$(cd "$(dirname "$0")" && pwd); D=${1:?which folder?}; T=${2:-2560x1440@60}; S=${3:-1.25}; shift 3 || true
if [ -z "$KEEP" ]; then # KEEP=1: opens a new session in the same folder, with whatever was installed there
rm -rf "$D"; mkdir -p "$D"/{run,config/glib-2.0/settings,data/gnome-shell/extensions,cache,state}; chmod 700 "$D/run"
# copies, never links: GNOME updates or deletes what it finds there. Only this extension is linked, to try the code being written.
for e in "$HERE/test@aesthetic" "$@"; do case "$e" in *aesthetic@ta2b) ln -s "$e" "$D/data/gnome-shell/extensions/" ;; *) cp -rL "$e" "$D/data/gnome-shell/extensions/" ;; esac; done
touch "$D/data/gnome-shell/update-check-50" # no search for updates on the network
L=$(cd "$D/data/gnome-shell/extensions"; for e in *; do printf "'%s'," "$e"; done)
cat > "$D/config/glib-2.0/settings/keyfile" <<K
[org/gnome/shell]
enabled-extensions=${LIST:-[${L%,}]}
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
[ -z "$THEME" ] || { mkdir -p "$D/data/themes"; cp -rL "$THEME" "$D/data/themes/"; printf "[org/gnome/shell/extensions/user-theme]\nname='%s'\n" "$(basename "$THEME")" >> "$D/config/glib-2.0/settings/keyfile"; } # THEME=folder: with a GNOME theme
mkdir -p "$D/home/.local"; ln -s "$D/config" "$D/home/.config"; ln -s "$D/data" "$D/home/.local/share"
[ -n "$BARE" ] || ln -s "$HERE/../fonts" "$D/data/fonts"
fi
# no logind, no network, no power off: the real system stays out of reach
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS NOTIFY_SOCKET GNOME_SETUP_DISPLAY SESSION_MANAGER XDG_SESSION_ID DESKTOP_AUTOSTART_ID
export XDG_RUNTIME_DIR="$D/run" XDG_CONFIG_HOME="$D/config" XDG_DATA_HOME="$D/data" XDG_CACHE_HOME="$D/cache" XDG_STATE_HOME="$D/state"
export HOME="$D/home" # never the real home folder: nothing tried here may reach it
if [ -z "$BARE" ]; then # BARE=1: only what the install script has put in place
export AESTHETIC_ASSETS=${ASSETS:-$(realpath "$HERE/../assets")} AESTHETIC_ENGINE=${AESTHETIC_ENGINE:-$(realpath "$HERE/..")}
fi
export GSETTINGS_BACKEND=keyfile GIO_USE_VFS=local GIO_USE_VOLUME_MONITOR=unix NO_AT_BRIDGE=1 LANG=${SESSION_LANG:-en_US.UTF-8} XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME
exec dbus-run-session --config-file="$HERE/bus.conf" -- bash -c 'export DBUS_SYSTEM_BUS_ADDRESS="$DBUS_SESSION_BUS_ADDRESS"; echo "$DBUS_SESSION_BUS_ADDRESS" > "'"$D"'/bus"; echo $$ > "'"$D"'/pid"; [ -n "$PROFILER" ] && export LD_PRELOAD="$PROFILER" PROF_DIR="'"$D"'"; exec gnome-shell --headless --no-x11 --wayland-display test --virtual-monitor '"$T"' > "'"$D"'/journal" 2>&1'
