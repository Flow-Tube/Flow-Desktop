#!/usr/bin/env bash
# Applies the iOS port to this checkout, in the order the scripts build on each other.
# Every script stops on a snippet it can't find; cosmetic edits only print a SKIPPED line.
set -euo pipefail
cd "$(dirname "$0")/.."
for script in ios-shared-edits ios-port ios-ui ios-adaptive ios-mini-player ios-mini-player-size \
              ios-mini-controls ios-sheet-fade ios-immersive ios-no-sideways-scroll \
              ios-home-cards ios-watch-layout ios-import ios-player-hls ios-liquid-glass \
              ios-codecs ios-settings ios-player-extras ios-library-extras ios-music-extras ios-playback ios-carplay ios-look-extras; do
  python3 "$script.py"
done
