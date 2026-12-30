#!/bin/bash
# installs then removes everything in made-up accounts, without opening a GNOME, and shows what is left behind. usage: setup-test.sh empty-folder
HERE=$(cd "$(dirname "$0")" && pwd); D=${1:?which folder?}; mkdir -p "$D"; D=$(cd "$D" && pwd)
[ -z "$(ls -A "$D")" ] || { echo "$D is not empty"; exit 1; }

account() ( # name of the starting point
    H=$D/$1/home; K=$H/.config/glib-2.0/settings/keyfile; E=$H/.local/share/gnome-shell/extensions; mkdir -p "${K%/*}" "$D/$1/run"; touch "$K"
    b() { env -i XDG_CURRENT_DESKTOP=GNOME LANG=en_US.UTF-8 PATH=/usr/bin:/bin SHELL=/bin/zsh HOME="$H" XDG_RUNTIME_DIR="$D/$1/run" DBUS_SESSION_BUS_ADDRESS=unix:path=/nonexistent GSETTINGS_BACKEND=keyfile "${@:2}"; }
    set_() { b "$1" gsettings set "${@:2}"; }
    files() { (cd "$H" && find . \( -type f -o -type l \) -not -name keyfile -not -path './.cache/*' -print0 | sort -z | xargs -0r md5sum); }
    keys() { awk '/^\[/ { s = $0; next } /=/ { gsub(/@as |, */, ""); print s $0 }' "$K" | sort; }
    case $1 in
        bashrc) printf 'alias a=b' > "$H/.bashrc" ;; # no new line at the end
        busy) mkdir -p "$H/dot" "$H/.config/ghostty" "$H/.themes/Rosepine-B-LB-Dark" "$E/pip-on-top@rafostar.github.com"
            echo 'export A=1' > "$H/dot/rc"; ln -s dot/rc "$H/.bashrc"; echo 'font-size = 15' > "$H/.config/ghostty/config"; echo x > "$H/.themes/Rosepine-B-LB-Dark/mine"; echo '{"version": 99}' > "$E/pip-on-top@rafostar.github.com/metadata.json"
            set_ "$1" org.gnome.desktop.interface accent-color pink; set_ "$1" org.gnome.shell favorite-apps "['org.gnome.Ptyxis.desktop', 'org.gnome.Calculator.desktop']"
            set_ "$1" org.gnome.shell enabled-extensions "['dash-to-dock@micxgx.gmail.com', 'pip-on-top@rafostar.github.com']" ;;
    esac
    files > "$D/$1/files"; keys > "$D/$1/keys"
    b "$1" "$HERE/../install.sh" $([ "$1" != desktop-only ] || echo --desktop-only) >/dev/null || echo "install failed"
    if [ "$1" = changed ]; then set_ "$1" org.gnome.desktop.interface accent-color red; b "$1" "$HERE/../install.sh" >/dev/null; fi # a setting changed since stays as it is, now and after removal
    b "$1" "$H/.local/bin/aesthetic" status | tail -1
    b "$1" "$H/.local/bin/aesthetic" remove >/dev/null || echo "remove failed"
    files | diff "$D/$1/files" - && keys | diff "$D/$1/keys" - && echo "nothing left behind"
)
for a in empty bashrc busy changed desktop-only; do account $a > "$D/$a.txt" 2>&1 & done; wait
for a in empty bashrc busy changed desktop-only; do echo "== $a"; cat "$D/$a.txt"; done
echo '(expected: only the red accent in "changed")'
