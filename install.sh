#!/bin/sh
# Installs or updates aestheticFedora42-theme in the home folder, no admin rights needed.
# usage: git clone <repository address> && cd <folder> && ./install.sh        to remove everything: aesthetic remove
set -eu
cd "$(dirname "$(readlink -f "$0")")"
fail() { printf 'Installation stopped: %s\n' "$1" >&2; exit 1; }

[ "$(id -u)" -ne 0 ] || fail "run this script without sudo, everything goes into your home folder."
[ "$(uname -m)" = x86_64 ] || fail "only 64-bit PCs (x86_64) are supported."
command -v gnome-shell >/dev/null || fail "GNOME is not installed."
V=$(gnome-shell --version | grep -oE '[0-9]+' | head -n 1)
[ "$V" = 50 ] || fail "GNOME 50 is required, and this PC has GNOME $V."
for c in gjs glib-compile-schemas fc-cache; do command -v $c >/dev/null || fail "the $c command is missing."; done
[ -f assets/wallpapers.json ] && [ -d assets/wallpapers ] || fail "the wallpapers are missing (assets folder)."
[ "$(df -Pk "$HOME" | awk 'NR == 2 { print $4 }')" -gt 102400 ] || fail "at least 100 MB must be free in $HOME."
ls /usr/share/vulkan/icd.d/*.json >/dev/null 2>&1 || echo "Warning: no Vulkan driver found, the live wallpapers will not show up."

# the wallpaper program: the one provided if it suits this system, otherwise it is compiled
works() { [ -x "$1" ] && ! ldd "$1" 2>&1 | grep -q 'not found'; }
if ! works aesthetic-engine; then
    if ! works engine/target/release/aesthetic-engine; then
        command -v cargo >/dev/null || fail "the wallpaper program has to be compiled on this system. Install Rust (https://rustup.rs), then run ./install.sh again"
        echo "Compiling the wallpaper program, one to two minutes..."
        (cd engine && CARGO_TARGET_DIR=target cargo build --release)
        works engine/target/release/aesthetic-engine || fail "compiling did not produce a working program."
    fi
    cp engine/target/release/aesthetic-engine aesthetic-engine
fi

sh extension/aesthetic install
echo 'Next: "aesthetic stop" brings your previous GNOME back, "aesthetic remove" removes everything.'
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "(~/.local/bin is not in your PATH: use ~/.local/bin/aesthetic)" ;; esac
