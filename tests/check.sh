#!/bin/bash
# checks the syntax of the extension
T=$(mktemp -d); for f in "$(dirname "$0")"/../extension/*.js; do cp "$f" "$T/$(basename "$f" .js).mjs"; node --check "$T/$(basename "$f" .js).mjs" || exit 1; done; rm -r "$T"
