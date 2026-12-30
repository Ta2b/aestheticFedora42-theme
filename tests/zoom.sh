#!/bin/bash
# enlarged picture of a piece of the screen. usage: zoom.sh folder output.png x y w h factor
"$(dirname "$0")/screenshot.sh" "$1" "$2" "$3" "$4" "$5" "$6" >/dev/null && ffmpeg -v error -y -i "$2" -vf "scale=iw*$7:ih*$7:flags=neighbor" "$2.png" && mv "$2.png" "$2"
