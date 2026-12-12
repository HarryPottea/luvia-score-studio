#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 2 ]]; then
 echo 'Usage: build-world-wasm.sh <pinned WORLD src> <existing build directory>' >&2
 exit 2
fi
dir=$(cd "$(dirname "$0")" && pwd)
world=$(cd "$1" && pwd)
out=$(cd "$2" && pwd)
generated="$out/fixed-world"
node "$dir/prepare-world-worklet.mjs" "$world" "$generated"
cxx=${CXX:-g++}
"$cxx" -std=c++17 -O3 -I"$world" "$dir/pack-world-features.cpp" \
  "$world"/{cheaptrick,common,d4c,dio,fft,matlabfunctions,stonemask,synthesisrealtime}.cpp \
  -o "$out/pack-world-features"
exports='["_jwoo_render_create","_jwoo_render_destroy","_jwoo_render_source","_jwoo_render_f0","_jwoo_render_spectrum_f32","_jwoo_render_aperiodic_f32","_jwoo_render_seal","_jwoo_render_cents","_jwoo_render_wet","_jwoo_render_formant","_jwoo_render_gain","_jwoo_render_edit","_jwoo_render_output","_jwoo_render_seek","_jwoo_render_next","_jwoo_render_position"]'
em++ -std=c++17 -O3 -fwasm-exceptions -I"$generated" -I"$world" "$dir/world-render-abi.cpp" \
  "$world"/{common,fft,matlabfunctions}.cpp "$generated/synthesisrealtime.cpp" \
  --no-entry -sSTANDALONE_WASM=1 -sINITIAL_MEMORY=67108864 -sALLOW_MEMORY_GROWTH=0 \
  -sFILESYSTEM=0 -sMALLOC=emmalloc -sEXPORTED_FUNCTIONS="$exports" -o "$out/jwoo-world-research.wasm"

# Pinned timing DSP, separate module; never runs in the audio callback.
for spec in 'signalsmith-stretch https://github.com/Signalsmith-Audio/signalsmith-stretch.git 88061fd4eda56a2353c5d65c74aa3f4ccf76f9da' 'signalsmith-linear https://github.com/Signalsmith-Audio/linear.git 7bb1c8f36794d6980080ce817c91f8da8fe56a66'; do
 read -r name url pin <<< "$spec"
 git init "$out/$name"
 git -C "$out/$name" fetch --depth=1 "$url" "$pin"
 git -C "$out/$name" checkout --detach FETCH_HEAD
 test "$(git -C "$out/$name" rev-parse HEAD)" = "$pin"
done
# Materialize the header links for Windows Git checkouts as well.
mkdir -p "$out/timing-includes/signalsmith-linear"
cp "$out/signalsmith-linear/"*.h "$out/timing-includes/signalsmith-linear/"
em++ -std=c++17 -O3 -fwasm-exceptions -I"$out/signalsmith-stretch" -I"$out/timing-includes" "$dir/timing-wasm.cpp" \
 --no-entry -sSTANDALONE_WASM=1 -sINITIAL_MEMORY=67108864 -sALLOW_MEMORY_GROWTH=0 \
 -sFILESYSTEM=0 -sMALLOC=emmalloc -sEXPORTED_FUNCTIONS='["_malloc","_free","_jwoo_stretch_region"]' -o "$out/timing.wasm"
