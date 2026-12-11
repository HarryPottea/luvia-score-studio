#!/usr/bin/env bash
# Native research-only regression: compare audited fixed and upstream render.
set -euo pipefail
if [[ $# != 1 && $# != 2 ]]; then
  echo 'Usage: verify-world-noalloc.sh <pinned WORLD src> [authorized-48k-mono.f32]' >&2
  exit 2
fi
dir=$(cd "$(dirname "$0")" && pwd)
world=$(cd "$1" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
node "$dir/prepare-world-worklet.mjs" "$world" "$tmp/fixed"
sources=("$world"/{cheaptrick,common,d4c,dio,fft,matlabfunctions,stonemask}.cpp)
cxx=${CXX:-g++}
"$cxx" -std=c++17 -O3 -I"$world" "$dir/audit-world-render.cpp" "${sources[@]}" "$world/synthesisrealtime.cpp" -o "$tmp/base"
"$cxx" -std=c++17 -O3 -I"$tmp/fixed" -I"$world" "$dir/audit-world-render.cpp" "${sources[@]}" "$tmp/fixed/synthesisrealtime.cpp" -o "$tmp/new"
for input in synthetic ${2:+real}; do
  args=(); if [[ $input == real ]]; then args=("$2"); fi
  "$tmp/base" baseline "$tmp/upstream.pcm" "${args[@]}"
  "$tmp/new" fixed "$tmp/candidate.pcm" "${args[@]}"
  cmp "$tmp/upstream.pcm" "$tmp/candidate.pcm"
  sha256sum "$tmp/candidate.pcm"
done
