#!/bin/bash
# Creates a separate Apple Silicon development folder, not an installer.
# Do not edit the vendor Electron bundle, strip quarantine or touch release profiles.
set -euo pipefail
[[ $# = 6 ]] || { echo 'Usage: <native stage> <electron dist> <prepared site> <native packer> <new output> <exact revision>' >&2; exit 2; }
[[ "$(uname -s):$(uname -m)" = Darwin:arm64 ]] || { echo 'Apple Silicon build host required' >&2; exit 2; }
root="$(cd "$(dirname "$0")/../.." && pwd -P)"
stage="$(cd "$1" && pwd -P)"
dist="$(cd "$2" && pwd -P)"
site="$(cd "$3" && pwd -P)"
packer="$4" out="$5" revision="$6"
cd "$root"
[[ "$revision" =~ ^[0-9a-f]{40}$ && "$(git rev-parse HEAD)" = "$revision" && -z "$(git status --porcelain --untracked-files=no)" ]]
[[ ! -e "$out" && ! -L "$out" ]]
for f in "$dist/Electron.app/Contents/MacOS/Electron" "$stage/runtime/node" "$stage/engine/JwooRender" "$stage/engine/jwoo_world_analysis" "$packer"; do
 [[ -f "$f" && -x "$f" && ! -L "$f" ]]
 /usr/bin/lipo "$f" -verify_arch arm64
done
for f in "$dist/version" "$dist/LICENSE" "$stage/licenses/Node-LICENSE.txt" "$stage/licenses/OpenUtau-LICENSE.txt" "$stage/licenses/WORLD-LICENSE.txt" "$stage/licenses/Signalsmith-Stretch-LICENSE.txt" "$stage/licenses/Signalsmith-Linear-LICENSE.txt" "$site/index.html" "$site/assets/jwoo-prepared-preview/renderer.wasm"; do
 [[ -f "$f" && ! -L "$f" ]]
done
[[ "$(cat "$dist/version")" = 45.6.1 ]]
/usr/bin/codesign --verify --deep --strict "$dist/Electron.app"
mkdir "$out"
cleanup() { rc=$?; if [[ "$rc" != 0 ]]; then rm -rf -- "$out"; fi; }
trap cleanup EXIT
p="$out/JwooPayload"; mkdir -p "$p" "$out/App"
for part in runtime engine licenses; do
 [[ -d "$stage/$part" && ! -L "$stage/$part" ]]
 [[ -z "$(find "$stage/$part" -type l -print -quit)" ]]
 /usr/bin/ditto "$stage/$part" "$p/$part"
done
cp "$packer" "$p/engine/pack-world-features"
chmod +x "$p/engine/pack-world-features"
for f in main.cjs preload.cjs policy.cjs package.json; do git show "$revision:desktop/$f" > "$out/App/$f"; done
git archive "$revision" -- src vocal-engine package.json | tar -xf - -C "$p"
[[ ! -e "$p/vocal-engine/review-site" && -z "$(find "$site" -type l -print -quit)" ]]
/usr/bin/ditto "$site" "$p/vocal-engine/review-site"
/usr/bin/ditto "$dist/Electron.app" "$out/Electron.app"
cp "$dist/LICENSE" "$out/Electron-LICENSE.txt"
/usr/bin/codesign --verify --deep --strict "$out/Electron.app"
git show "$revision:research/live-audio/J-WOO-Prepared-Test-Signal.musicxml" > "$out/J-WOO-Prepared-Test-Signal.musicxml"
cat > "$out/Start-Prepared-Preview.command" <<'LAUNCH'
#!/bin/bash
set -euo pipefail
unset NODE_OPTIONS NODE_PATH ELECTRON_RUN_AS_NODE
root="$(cd "$(dirname "$0")" && pwd -P)"
export JWOO_DESKTOP_DEV_PREPARED=1
export JWOO_DESKTOP_DEV_PAYLOAD="$root/JwooPayload"
exec "$root/Electron.app/Contents/MacOS/Electron" "$root/App"
LAUNCH
chmod +x "$out/Start-Prepared-Preview.command"
cat > "$out/READ-FIRST.txt" <<README
J-WOO Prepared Preview for Apple Silicon. Not an installer or a notarized J-WOO release.
Keep this folder separate from existing J-WOO files. Close other J-WOO instances first.
Start with Start-Prepared-Preview.command using normal macOS permissions.
No models are included. Open the accompanying MusicXML and select the built-in test signal.
Exact revision: $revision. Physical device, listening and Logic acceptance not tested.
README
python3 "$root/research/live-audio/verify-mac-preview-payload.py" "$out" "$revision"
