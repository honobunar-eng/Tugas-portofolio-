#!/bin/bash
# usage: ./pack.sh <version> [outdir]  -> five-minutes_v<version>-<serial>.zip + five-minutes_render_v<version>-<serial>.ipynb
# serial = FM<yymmdd>-<6 hex of the code's sha1>: unique per build, so two builds of one version never overlap.
set -e; cd "$(dirname "$0")"; V=$1; OUT=${2:-..}; [ -n "$V" ] || { echo "version?"; exit 1; }
H=$(cat main.js imagine.js looks.js character.js rig.js script.mjs blender/*.py blender/*.mjs | sha1sum | cut -c1-6); SER="FM$(date +%y%m%d)-$H"; ID="v$V-$SER"
sed -i "s/\"version\": \"[^\"]*\"/\"version\": \"$V\"/; /\"serial\"/d" package.json && sed -i "s/\"version\": \"$V\",/\"version\": \"$V\",\n  \"serial\": \"$SER\",/" package.json
for f in *.js *.mjs; do node --check "$f"; done
zip -rq "$OUT/five-minutes_$ID.zip" assets audio character.js ik.js ik.test.mjs rig.js looks.js imagine.js imagine.html imagine.mjs architect.js sheet.html sheet.mjs gpu_modes.mjs gpu_probe.mjs render.mjs render_fast.mjs blender stills.mjs director.mjs index.html main.js package.json sfx.mjs script.mjs align.py tts.py estimate.mjs README.md ../LESSONS.md -x audio/sfx.wav 'blender/__pycache__/*'
sed "s/@VER@/$V/g" render.ipynb > "$OUT/five-minutes_render_$ID.ipynb"; python3 blender/make_notebook.py >/dev/null; sed "s/@VER@/$V/g" render_cycles.ipynb > "$OUT/five-minutes_cycles_$ID.ipynb"; echo "$ID"
