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
