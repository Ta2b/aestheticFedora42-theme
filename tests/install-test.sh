#!/bin/bash
# tries the install script from end to end, in a test home folder. usage: install-test.sh folder [extensions already there...]
HERE=$(cd "$(dirname "$0")" && pwd); D=${1:?which folder?}; shift; export BARE=1
b() { env -u XDG_CONFIG_HOME -u XDG_DATA_HOME HOME="$D/home" XDG_RUNTIME_DIR="$D/run" DBUS_SESSION_BUS_ADDRESS="$(cat "$D/bus")" GSETTINGS_BACKEND=keyfile "$@"; }
list() { "$HERE/eval.py" "$D" "return [global.settings.get_strv('enabled-extensions').map(u => u.split('@')[0]).join(' '), Main.extensionManager.lookup('aesthetic@ta2b')?.state ?? 'absent', Main.layoutManager.panelBox.visible]"; }
"$HERE/open.sh" "$D" 2560x1440@60 1.25 "$@"
sleep 3 # the test settings live in a single file: wait until the extensions are done writing to it
cp "$D/config/glib-2.0/settings/keyfile" "$D/before"
echo "1. install"; b "$HERE/../install.sh"; b "$D/home/.local/bin/aesthetic" status; list
echo "2. new session"; KEEP=1 "$HERE/open.sh" "$D" 2560x1440@60 1.25; sleep 2; list; "$HERE/screenshot.sh" "$D" "$D/installed.png"
b "$D/home/.local/bin/aesthetic" status; du -sh "$D/data/gnome-shell/extensions/aesthetic@ta2b"
if command -v ghostty >/dev/null; then
    echo "   terminal"; mkdir -p "$D/config/ghostty"; echo 'font-size = 13' > "$D/config/ghostty/config.ghostty"; b "$D/home/.local/bin/aesthetic" terminal on
    b ghostty +validate-config && b ghostty +show-config | grep -E '^(background|font-size|font-family) ='
fi
echo "3. back to regular GNOME, from the launcher"; "$HERE/ext.sh" "$D" "b.leave(); return 1"; sleep 2; list
echo "4. start again"; b "$D/home/.local/bin/aesthetic" start; sleep 2; list
echo "5. remove"; b "$D/home/.local/bin/aesthetic" remove; sleep 1; list
[ ! -f "$D/config/ghostty/config.ghostty" ] || { echo "terminal settings after removal:"; cat "$D/config/ghostty/config.ghostty"; }
echo "left behind:"; find "$D/home/" "$D/data" "$D/config" \( -iname "*aesthetic*" -o -iname "*ghostty*.svg" \) -not -path "*test@aesthetic*" 2>/dev/null; diff <(grep enabled "$D/before" | tr -d ' ') <(grep enabled "$D/config/glib-2.0/settings/keyfile" | tr -d ' ') && echo "list of extensions identical to the start"
