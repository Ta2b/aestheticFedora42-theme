#!/bin/bash
# films a session opening. usage: record-startup.sh folder "list of extensions" [extension folders...]; frames and notes go to folder.film
HERE=$(cd "$(dirname "$0")" && pwd); D=$1; export LIST=$2; shift 2
[ -f "$D/pid" ] && kill "$(cat "$D/pid")" 2>/dev/null; rm -rf "$D.film"; mkdir -p "$D.film"; export TRACE="$D.film"
"$HERE/open.sh" "$D" 2560x1440@60 1.25 "$@"
for _ in $(seq 60); do [ -f "$TRACE/done" ] && break; sleep .25; done
grep -vE "loading|ready" "$TRACE/notes.txt"; ls "$TRACE" | grep -c png
