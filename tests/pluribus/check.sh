#!/bin/bash
# Pre-push / CI guard for pluribus/index.html:
#  1. every inline <script> must parse (catches e.g. a // comment that swallowed the rest of a line)
#  2. the jsdom harnesses must run without page errors
# Exit code != 0 blocks the push (git pre-push hook) or fails the CI run.
set -euo pipefail
cd "$(dirname "$0")"
HTML=../../pluribus/index.html
fail=0
TMP=$(mktemp -d)
node -e '
const fs=require("fs"); const html=fs.readFileSync(process.argv[1],"utf8"); let i=0;
for(const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) fs.writeFileSync(process.argv[2]+"/s"+(i++)+".js",m[1]);
console.log(i+" inline scripts");' "$HTML" "$TMP"
for f in "$TMP"/*.js; do node --check "$f" || { echo "SYNTAX ERROR in inline script $(basename "$f")"; fail=1; }; done
rm -rf "$TMP"
[ $fail = 0 ] || exit 1
shopt -s nullglob
tests=(t*.js)
(( ${#tests[@]} > 0 ))
for test in "${tests[@]}"; do
  echo "Running $test"
  if ! output=$(timeout 90 node "$test" 2>&1); then
    echo "$output" >&2
    exit 1
  fi
  if ! grep -Fxq 'Harness passed' <<< "$output" || grep -E 'jsdomError' <<< "$output" | grep -v 'Not implemented'; then
    echo "$output" >&2
    exit 1
  fi
done
echo "Passed ${#tests[@]} browser harnesses"
