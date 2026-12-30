#!/bin/bash
# picture of the test screen. usage: screenshot.sh folder file.png [x y width height]
if [ -n "$3" ]; then M=screenshot_area_finish; A="s.screenshot_area($3, $4, $5, $6, f, end)"; else M=screenshot_finish; A="s.screenshot(false, f, end)"; fi
"$(dirname "$0")/eval.py" "$1" "
const {default: Shell} = await import('gi://Shell');
const s = new Shell.Screenshot(), f = Gio.File.new_for_path('$2').replace(null, false, 0, null);
await new Promise((ok, ko) => { const end = (o, r) => { try { ok(o.$M(r)) } catch (e) { ko(e) } };
$A; });
f.close(null); return '$2'"
