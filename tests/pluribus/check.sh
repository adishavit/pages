#!/bin/bash
# Pre-push / CI guard for pluribus/index.html and the js/ and css/ files it loads:
#  1. every script must parse (catches e.g. a // comment that swallowed the rest of a line)
#  2. every local file the page loads carries ?v=VERSION, so a new release never runs with cached old files
#  3. the jsdom harnesses must run without page errors
# Exit code != 0 blocks the push (git pre-push hook) or fails the CI run.
set -euo pipefail
cd "$(dirname "$0")"
# Install the test tools (jsdom, leaflet) when this checkout lacks them, so the checks run on a fresh machine with no extra step.
[ -d node_modules/jsdom ] && [ -d node_modules/leaflet ] || npm ci --no-audit --no-fund
HTML=../../pluribus/index.html
fail=0
TMP=$(mktemp -d)
node -e '
const fs=require("fs"); const html=require("../../tools/pluribus-page.js")(); let i=0;
for(const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) fs.writeFileSync(process.argv[2]+"/s"+(i++)+".js",m[1]);
console.log(i+" inline scripts");' "$HTML" "$TMP"
for f in "$TMP"/*.js; do node --check "$f" || { echo "SYNTAX ERROR in inline script $(basename "$f")"; fail=1; }; done
rm -rf "$TMP"
[ $fail = 0 ] || exit 1
node -e '
const fs=require("fs"),html=fs.readFileSync(process.argv[1],"utf8"),dir=require("path").dirname(process.argv[1]);
const version=fs.readFileSync(dir+"/js/core.js","utf8").match(/^const VERSION="([^"]+)";$/m)[1];
const refs=[...html.matchAll(/<(?:script src|link rel="stylesheet" href)="(?![a-z]+:|\/\/)([^"?]+)(?:\?v=([^"]*))?"/g)];
const bad=refs.filter(m=>m[2]!==version||!fs.existsSync(dir+"/"+m[1]));
if(!refs.length||bad.length){console.log("Local files in index.html must exist and end in ?v="+version+": "+bad.map(m=>m[0]).join(" "));process.exit(1);}
const parts=refs.filter(m=>/^js\//.test(m[1])).length-1, counted=+(fs.readFileSync(dir+"/js/start.js","utf8").match(/__appParts===(\d+)/)||[])[1];
if(counted!==parts){console.log("js/start.js counts "+counted+" app files before it, index.html loads "+parts+": update the boot check");process.exit(1);}
console.log(refs.length+" local files at ?v="+version);' "$HTML"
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
