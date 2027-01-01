#!/bin/sh
# Installs or updates aestheticFedora42-theme in the home folder, no admin rights needed: the desktop, the terminal, the shell and the GNOME settings that go with them.
# usage: git clone <repository address> && cd <folder> && ./install.sh [--desktop-only]        to remove everything: aesthetic remove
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

# the prompt and terminal tools, which the school does not provide: straight from their authors, and checked
get() { # name, address, checksum, [archive member]
    { command -v "$1" >/dev/null || [ -x "$HOME/.local/bin/$1" ] || [ -x "downloads/$1" ]; } && return 0
    local member="${4:-$1}"
    echo "Downloading $1..."; mkdir -p downloads
    if ! { curl -fsSL --retry 2 --max-time 120 -o downloads/archive "$2" && echo "$3  downloads/archive" | sha256sum -c --status && tar -xOzf downloads/archive "$member" > "downloads/$1" && chmod +x "downloads/$1"; }; then
        rm -f "downloads/$1"; echo "Warning: $1 could not be downloaded, the terminal does without it for now. To try again: ./install.sh"
    fi
    rm -f downloads/archive
}
case " $* " in *" --desktop-only "*) ;; *)
    get starship https://github.com/starship/starship/releases/download/v1.25.0/starship-x86_64-unknown-linux-musl.tar.gz 0169f187e927a0ee9abf41bb80e316717fea6e37e404267bca5134c6ea10c0ed
    get fzf https://github.com/junegunn/fzf/releases/download/v0.74.4/fzf-0.74.4-linux_amd64.tar.gz 05e6813a337cc722c3ed07e54a764b75cc5d671e2e60459db0ba696ee5fa7504
    get eza https://github.com/eza-community/eza/releases/download/v0.23.5/eza_x86_64-unknown-linux-musl.tar.gz e06eebab74b73d6b7d51a796a353824b001bea82df077706382e100815d28904 ./eza
    get bat https://github.com/sharkdp/bat/releases/download/v0.27.0/bat-v0.27.0-x86_64-unknown-linux-musl.tar.gz 350b244087c555d316f82c3c2ee45e3273b4dac2530890be892452eb8aa3d22c bat-v0.27.0-x86_64-unknown-linux-musl/bat
    get fd https://github.com/sharkdp/fd/releases/download/v10.5.2/fd-v10.5.2-x86_64-unknown-linux-musl.tar.gz 7e2d07fa2b8807642aaec67b7e2972a9fbe4db26fcb340a7372392db42b26694 fd-v10.5.2-x86_64-unknown-linux-musl/fd ;;
esac

sh extension/aesthetic install "$@"
case " $* " in *" --desktop-only "*) ;; *)
    command -v ghostty >/dev/null || echo "Ghostty is missing, so the terminal keeps its usual look. Install it (https://ghostty.org), then run ./install.sh again." ;;
esac
echo 'Next: "aesthetic stop" brings your previous GNOME back, "aesthetic remove" removes everything.'
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "(~/.local/bin is not in your PATH: use ~/.local/bin/aesthetic)" ;; esac
