#!/bin/sh
# Installe ou met à jour Bureau dans le dossier personnel, sans droits d'administration.
# usage : git clone <adresse du dépôt> && cd <dossier> && ./install.sh        pour tout enlever : bureau retire
set -eu
cd "$(dirname "$(readlink -f "$0")")"
# messages en français ou en anglais, selon la langue du terminal : mot "français" "anglais"
case "${LANGUAGE:-${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}}" in fr*) mot() { printf '%s\n' "$1"; } ;; *) mot() { printf '%s\n' "$2"; } ;; esac
non() { printf '%s%s\n' "$(mot 'Installation arrêtée : ' 'Installation stopped: ')" "$(mot "$1" "$2")" >&2; exit 1; }

[ "$(id -u)" -ne 0 ] || non "lance ce script sans sudo, tout va dans ton dossier personnel." "run this script without sudo, everything goes into your home folder."
[ "$(uname -m)" = x86_64 ] || non "Bureau ne fonctionne que sur un PC 64 bits (x86_64)." "Bureau only works on a 64-bit PC (x86_64)."
command -v gnome-shell >/dev/null || non "GNOME n'est pas installé." "GNOME is not installed."
V=$(gnome-shell --version | grep -oE '[0-9]+' | head -n 1)
[ "$V" = 50 ] || non "il faut GNOME 50, et ce PC a GNOME $V." "GNOME 50 is required, and this PC has GNOME $V."
for c in gjs glib-compile-schemas fc-cache; do command -v $c >/dev/null || non "la commande $c manque." "the $c command is missing."; done
[ -f donnees/fonds.json ] && [ -d donnees/fonds ] || non "les fonds manquent (dossier donnees)." "the wallpapers are missing (donnees folder)."
[ "$(df -Pk "$HOME" | awk 'NR == 2 { print $4 }')" -gt 102400 ] || non "il faut au moins 100 Mo libres dans $HOME." "at least 100 MB must be free in $HOME."
ls /usr/share/vulkan/icd.d/*.json >/dev/null 2>&1 || mot "Attention : aucun pilote Vulkan trouvé, les fonds animés ne s'afficheront pas." "Warning: no Vulkan driver found, the live wallpapers will not show up."

# le programme des fonds : celui fourni s'il convient à ce système, sinon on le compile
convient() { [ -x "$1" ] && ! ldd "$1" 2>&1 | grep -q 'not found'; }
if ! convient bureau-coeur; then
    if ! convient coeur/target/release/bureau-coeur; then
        command -v cargo >/dev/null || non "le programme des fonds doit être compilé sur ce système. Installe Rust (https://rustup.rs), puis relance ./install.sh" "the wallpaper program has to be compiled on this system. Install Rust (https://rustup.rs), then run ./install.sh again"
        mot "Compilation du programme des fonds, une à deux minutes..." "Compiling the wallpaper program, one to two minutes..."
        (cd coeur && CARGO_TARGET_DIR=target cargo build --release)
        convient coeur/target/release/bureau-coeur || non "la compilation n'a pas donné de programme utilisable." "compiling did not produce a working program."
    fi
    cp coeur/target/release/bureau-coeur bureau-coeur
fi

sh extension/bureau installe
mot "Ensuite : « bureau arrete » rend ton GNOME d'avant, « bureau retire » enlève tout." 'Next: "bureau stop" brings your previous GNOME back, "bureau remove" removes everything.'
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) mot "(~/.local/bin n'est pas dans ton PATH : utilise ~/.local/bin/bureau)" "(~/.local/bin is not in your PATH: use ~/.local/bin/bureau)" ;; esac
