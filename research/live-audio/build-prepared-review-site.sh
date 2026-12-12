#!/usr/bin/env bash
# Private candidate-only site build; never copy this over a production release.
set -euo pipefail
if [[ $# != 2 ]]; then
 echo 'Usage: build-prepared-review-site.sh <world-wasm build directory> <new review site directory>' >&2
 exit 2
fi
root=$(cd "$(dirname "$0")/../.." && pwd)
wasm=$(cd "$1" && pwd)
if [[ -e "$2" ]]; then echo 'Select a new candidate directory' >&2;exit 2;fi
mkdir -p "$2"
out=$(cd "$2" && pwd)
cd "$root"
VITE_JWOO_PREPARED_PREVIEW=1 npm run build -- --outDir "$out"
dir="$out/assets/jwoo-prepared-preview"
mkdir -p "$dir"
cp "$wasm/jwoo-world-research.wasm" "$dir/renderer.wasm"
cp research/live-audio/world-wasm-core.mjs "$dir/world-wasm-core.js"
sed -e 's|\./world-wasm-core\.mjs|./world-wasm-core.js|' -e 's|\./timing-patch-mixer\.mjs|./timing-patch-mixer.js|' research/live-audio/world-wasm-worklet.mjs > "$dir/worklet.js"
cp "$wasm/timing.wasm" "$dir/timing.wasm"
cp research/live-audio/timing-patch-mixer.mjs "$dir/timing-patch-mixer.js"

sed -e 's|\./world-wasm-core\.mjs|./world-wasm-core.js|' -e 's|\./timing-patch-mixer\.mjs|./timing-patch-mixer.js|' research/live-audio/continuous-monitor-worklet.mjs > "$dir/continuous-worklet.js"
