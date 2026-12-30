#!/bin/bash
# filme une ouverture de session. usage : demarrage.sh dossier "liste d'extensions" [dossiers d'extensions...] ; images et notes dans dossier/film
ICI=$(cd "$(dirname "$0")" && pwd); D=$1; export LISTE=$2; shift 2
[ -f "$D/pid" ] && kill "$(cat "$D/pid")" 2>/dev/null; rm -rf "$D.film"; mkdir -p "$D.film"; export TRACE="$D.film"
"$ICI/ouvre.sh" "$D" 2560x1440@60 1.25 "$@"
for _ in $(seq 60); do [ -f "$TRACE/fini" ] && break; sleep .25; done
grep -vE "chargement|prête" "$TRACE/notes.txt"; ls "$TRACE" | grep -c png
