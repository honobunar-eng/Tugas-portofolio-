#!/bin/bash
# ./new_short.sh <name> <voice.mp3> <script.txt> [template=trips]
# A new film from the studio template: the engine, sets kit, props, checks and notebook are copied; the script and voice are set and aligned.
# The story-specific sets and shots in main.js are then rewritten for the new script (see README.md, stage 3).
set -e; N=${1:?name}; V=${2:?voice mp3}; T=${3:?script txt, one sentence per line}; TPL=${4:-trips}
S=$(cd "$(dirname "$0")" && pwd); R=$(dirname "$S"); D="$R/$N"; [ -e "$D" ] && { echo "$D exists"; exit 1; }
mkdir -p "$D" && tar -C "$R/$TPL" --exclude=node_modules --exclude=audio --exclude='*.zip' --exclude=out -cf - . | tar -C "$D" -xf -
ln -s "$(readlink -f "$R/$TPL/node_modules")" "$D/node_modules"; mkdir -p "$D/audio"; cp "$V" "$D/audio/voice.mp3"
python3 - "$T" "$D/script.mjs" <<'PY'
import json, sys
lines = [l.strip() for l in open(sys.argv[1], encoding='utf-8') if l.strip()]
title = lines[0] if lines[0].isupper() else None
body = lines[1:] if title else lines
open(sys.argv[2], 'w').write(f"// The script{' of ' + title if title else ''}, one line per sentence (the title is an on-screen chip).\nexport const LINES = {json.dumps(body, ensure_ascii=False, indent=2)};\nexport const WORD_LINES = LINES.map(l => l.split(/\\s+/));   // caption words, same split everywhere\n")
print(len(body), 'lines', '| title:', title)
PY
sed -i "s/\"name\": \"[^\"]*\"/\"name\": \"$N\"/" "$D/package.json"; sed -i "s/trips_/${N}_/g" "$D/pack.sh"; sed -i "s/\/content\/trips/\/content\/$N/g; s/trips_/${N}_/g" "$D/render.ipynb"
(cd "$D" && python3 align.py audio/voice.mp3)
echo "made $D. Next: rewrite the sets, the shots (SHOTS) and sfx.mjs cue list for this script, then ../studio/gate.sh $D"
