#!/bin/bash
# The studio gate: run from anywhere, ./gate.sh <project-dir>. Every check here once caught a real bug in a delivered package.
# Nothing is packed until all of them pass: syntax, the sound cue list, contacts (floor/walls/door/camera), head size.
set -u; P=$(cd "${1:?project dir}" && pwd); S=$(cd "$(dirname "$0")" && pwd); export PW=${PW:-$(npm root -g)/playwright}; fail=0
echo "== syntax"; for f in "$P"/*.js "$P"/*.mjs; do node --check "$f" || { echo "FAIL $f"; fail=1; }; done
echo "== sound cues"; node "$P/sfx.mjs" /tmp/gate_sfx.wav >/dev/null 2>&1 && echo "PASS sfx" || { echo "FAIL sfx.mjs (cue list from another film?)"; fail=1; }
echo "== contacts"; if [ -f "$P/checks.mjs" ]; then out=$(node "$P/checks.mjs" 0.25 2>&1); rc=$?; echo "$out" | grep -E "^(PASS|FAIL)"; [ $rc = 0 ] || fail=1; else echo "SKIP no checks.mjs"; fi
echo "== head size"; out=$(node "$S/headsize.mjs" "$P" 2>&1); rc=$?; echo "$out" | tail -2; [ $rc = 0 ] || fail=1
[ $fail = 0 ] && echo "GATE PASS" || echo "GATE FAIL"; exit $fail
