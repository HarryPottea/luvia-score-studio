#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/artifacts/vocal-mac"
WORK="$(mktemp -d)"
WORK="$(cd "$WORK" && pwd -P)"
ROOT="$(cd "$ROOT" && pwd -P)"
trap 'rc=$?; echo "MAC_BUILD_EXIT=$rc"; rm -rf "$WORK"' EXIT
trap 'echo "MAC_BUILD_FAILED line=$LINENO status=$?" >&2' ERR
[[ "$(uname -s)" = Darwin ]] || { echo "macOS build host required"; exit 1; }
case "$(uname -m)" in arm64) RID=osx-arm64;; x86_64) RID=osx-x64;; *) exit 1;; esac
UPSTREAM=08222cb7c48c4ab47faa34a6efc34e2c00898a1e
git init -q "$WORK/OpenUtau"
git -C "$WORK/OpenUtau" remote add origin https://github.com/openutau/OpenUtau.git
git -C "$WORK/OpenUtau" fetch --depth 1 origin "$UPSTREAM"
git -C "$WORK/OpenUtau" checkout --detach FETCH_HEAD
[[ "$(git -C "$WORK/OpenUtau" rev-parse HEAD)" = "$UPSTREAM" ]]
# Patch ONLY the isolated build copy; do not use existing ~/Library/OpenUtau.
python3 "$ROOT/vocal-engine/native/prepare-upstream.py" "$WORK/OpenUtau" "$RID"
STAGE="$WORK/stage"
mkdir -p "$STAGE/engine" "$STAGE/src" "$STAGE/runtime" "$STAGE/licenses" "$STAGE/vocal-engine" "$OUT"
SDK="$(dotnet --list-sdks | awk '$1 ~ /^10\.0\.[0-9]+$/ {v=$1} END {print v}')"
[[ -n "$SDK" ]]
printf '{"sdk":{"version":"%s","rollForward":"disable"}}\n' "$SDK" > "$WORK/global.json"
PROJECT="$ROOT/vocal-engine/native/JwooRender.csproj"
(
 cd "$WORK"
 dotnet --version
 dotnet restore "$PROJECT" -r "$RID" -p:OpenUtauRoot="$WORK/OpenUtau" --disable-parallel -m:1
 dotnet publish "$PROJECT" -c Release -r "$RID" --self-contained true --no-restore -p:OpenUtauRoot="$WORK/OpenUtau" -m:1 -o "$STAGE/engine"
)
echo 'MAC_NATIVE_PUBLISH_PASS'
if [[ "${JWOO_STAGE1_PACKAGE_COMPACT:-0}" = 1 ]]; then node "$ROOT/vocal-engine/stage1-package-size.mjs" "$WORK"; fi
# Verify the installed library, not just the NuGet restore/build exit code.
if [[ "$RID" = osx-x64 ]]; then
  ORT="$STAGE/engine/libonnxruntime.dylib"
  [[ -f "$ORT" ]] || { echo "INTEL_ORT_NATIVE_ASSET_MISSING" >&2; exit 1; }
  file "$ORT"
  lipo "$ORT" -verify_arch x86_64
  otool -L "$ORT"
  JWOO_ENGINE_DATA="$WORK/ort-probe" "$STAGE/engine/JwooRender" ort-probe 1.23.2
fi
# Vendor the exact runtime supplied by the CI toolchain; keep distribution notices.
NODE="$(command -v node)"
cp "$NODE" "$STAGE/runtime/node"
NODE_ROOT="$(cd "$(dirname "$NODE")/.." && pwd)"
[[ -f "$NODE_ROOT/LICENSE" ]] || { echo "Node license missing"; exit 1; }
cp "$NODE_ROOT/LICENSE" "$STAGE/licenses/Node-LICENSE.txt"
cp "$WORK/OpenUtau/LICENSE.txt" "$STAGE/licenses/OpenUtau-LICENSE.txt"
# Preserve native dependency license/notice files available from restored packages.
find "$HOME/.nuget/packages" -type f \( -iname 'license*' -o -iname 'notice*' \) -size -2M -print0 | while IFS= read -r -d '' f; do rel="${f#"$HOME/.nuget/packages/"}"; mkdir -p "$STAGE/licenses/nuget/$(dirname "$rel")"; cp "$f" "$STAGE/licenses/nuget/$rel"; done
cp "$ROOT/src/vocal-core.js" "$STAGE/src/"
cp "$ROOT/src/vocal-workflow.js" "$ROOT/src/vocal-analysis.js" "$ROOT/src/vocal-tuning.js" "$ROOT/src/vocal-timing.js" "$STAGE/src/"
cp "$ROOT/vocal-engine/analysis-service.mjs" "$ROOT/vocal-engine/tuning-service.mjs" "$ROOT/vocal-engine/timing-service.mjs" "$STAGE/vocal-engine/"
if [[ -n "${JWOO_ANALYZER:-}" ]]; then
  cp "$JWOO_ANALYZER" "$STAGE/engine/jwoo_world_analysis"
  chmod +x "$STAGE/engine/jwoo_world_analysis"
  cp "$JWOO_WORLD_LICENSE" "$STAGE/licenses/WORLD-LICENSE.txt"
  cp "$JWOO_STRETCH_LICENSE" "$STAGE/licenses/Signalsmith-Stretch-LICENSE.txt"
  cp "$JWOO_LINEAR_LICENSE" "$STAGE/licenses/Signalsmith-Linear-LICENSE.txt"
fi
cp "$ROOT/vocal-engine/server.mjs" "$ROOT/vocal-engine/wav-gate.mjs" "$ROOT/vocal-engine/install-manager.mjs" "$ROOT/vocal-engine/voice-catalog.mjs" "$ROOT/vocal-engine/desktop-entry.mjs" "$ROOT/vocal-engine/session-store.mjs" "$ROOT/vocal-engine/engine-updater.mjs" "$ROOT/vocal-engine/update-policy.mjs" "$ROOT/vocal-engine/desktop-bootstrap.mjs" "$ROOT/vocal-engine/stage5-installed-e2e.mjs" "$ROOT/vocal-engine/review-site.mjs" "$STAGE/vocal-engine/"
if [[ "${JWOO_STAGE7_RELEASE:-0}" = 1 ]]; then
 [[ -f "$ROOT/dist/index.html" ]] || exit 1
 ditto "$ROOT/dist" "$STAGE/vocal-engine/review-site"
fi
printf '{"type":"module"}\n' > "$STAGE/package.json"
"$STAGE/runtime/node" --check "$STAGE/vocal-engine/server.mjs"
"$STAGE/runtime/node" --check "$STAGE/vocal-engine/wav-gate.mjs"
"$STAGE/runtime/node" --input-type=module -e 'import {pathToFileURL} from "node:url"; await import(pathToFileURL(process.argv[1]).href)' "$STAGE/vocal-engine/wav-gate.mjs"
cp "$ROOT/vocal-engine/macos/setup.mjs" "$STAGE/"
cp "$ROOT/vocal-engine/voice-import.mjs" "$STAGE/"
cp "$ROOT/vocal-engine/macos/Add-Voice.command" "$STAGE/"
chmod +x "$STAGE/Add-Voice.command"
cp "$ROOT/vocal-engine/macos/Install.command" "$STAGE/"
chmod +x "$STAGE/Install.command" "$STAGE/runtime/node" "$STAGE/engine/JwooRender"
echo 'MAC_STAGE_FILES_READY'
# Native discovery must run against a clean temporary isolated profile, never a real user's data.
JWOO_ENGINE_DATA="$WORK/smoke" "$STAGE/engine/JwooRender" list > "$WORK/list.json"
"$STAGE/runtime/node" -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));if(!Array.isArray(a)||a.length)process.exit(1)' "$WORK/list.json"
echo 'MAC_NATIVE_DISCOVERY_PASS'
# Prepared-audio proof uses the actual native build and no downloaded models.
# The ordinary installer workflow never takes this hosted, early-exit path.
if [[ "${JWOO_MAC_PREPARED_STAGE:-0}" = 1 ]]; then
  [[ "${CI:-}" = true && "${RUNNER_ENVIRONMENT:-}" = github-hosted && "$RID" = osx-arm64 ]]
  [[ "${JWOO_PREPARED_MAC_OUTPUT:-}" = "$RUNNER_TEMP/jwoo-prepared-mac" ]]
  bash "$ROOT/research/live-audio/stage-mac-prepared-preview.sh" "$STAGE" "$RUNNER_TEMP/electron-v45.6.1-darwin-arm64.zip" \
    "$JWOO_PREPARED_MAC_SITE" "$JWOO_PREPARED_MAC_PACKER" "$JWOO_PREPARED_MAC_OUTPUT" "$GITHUB_SHA"
  exit 0
fi
# Additional opt-in CI proof; no model remains in packaged engine.
if [[ "${JWOO_STAGE0_V17_POC:-0}" = 1 ]]; then
  "$STAGE/runtime/node" "$ROOT/vocal-engine/stage0-chiaki-v17-poc.mjs" "$STAGE/engine/JwooRender" --ci-stage0-official-chiaki
fi
# Actual licensed model render on Apple Silicon CI; model is downloaded to a private temp profile and removed.
# MediaFire's terms prohibit automated retrieval without authorization.
# Preserve historical compatibility evidence; do not repeat scraping or
# claim a user-ready male model. Female native acceptance remains required.
if [[ "$RID" = osx-arm64 ]]; then
  "$STAGE/runtime/node" "$ROOT/vocal-engine/real-chiaki-smoke.mjs" "$STAGE/engine/JwooRender" "$WORK/real-chiaki" --ci-licensed-chiaki-render
fi
if [[ "${JWOO_STAGE0_MALE_COMPAT_POC:-0}" = 1 ]]; then
  echo 'MALE_SOURCE_AUTHORIZATION_REQUIRED: automated MediaFire retrieval disabled' >&2
  exit 1
fi
if [[ "${JWOO_STAGE1_REAL_INSTALL:-0}" = 1 ]]; then
  "$STAGE/runtime/node" "$ROOT/vocal-engine/stage1-real-install.mjs" "$STAGE/engine/JwooRender" --ci-stage1-managed-install
fi
# Unsigned internal test artifact, NOT public release or automatic installation.
# Do not publish an incomplete image. Retry only transient image creation
# failures, with a fresh output file, and retain the exact diagnostics.
IMAGE="$OUT/J-WOO-Vocal-Engine-$RID-preview.dmg"
TEMP="$WORK/package.dmg"
echo "MAC_DMG_CREATE_START rid=$RID"
du -sh "$STAGE"
df -h "$WORK"
created=0
for attempt in 1 2 3; do
  rm -f "$TEMP"
  echo "MAC_DMG_CREATE attempt=$attempt"
  if hdiutil create -ov -volname "J-WOO Vocal Engine Preview" -srcfolder "$STAGE" -format UDZO "$TEMP"; then
    if hdiutil verify "$TEMP"; then
      created=1
      break
    fi
  fi
  echo "MAC_DMG_CREATE_OR_VERIFY_FAILED attempt=$attempt" >&2
  if [[ "$attempt" != 3 ]]; then sleep 3; fi
done
[[ "$created" = 1 ]] || { echo "DMG creation/verification failed" >&2; exit 1; }
# Confirm that the image can be mounted and its required payload matches
# the built stage, without executing anything from the mounted image.
MOUNT="$WORK/verify-mount"
mkdir "$MOUNT"
hdiutil attach -readonly -nobrowse -mountpoint "$MOUNT" "$TEMP"
verified=0
if diff -qr "$STAGE" "$MOUNT" -x .DS_Store -x .Trashes -x .fseventsd -x .Spotlight-V100; then
  verified=1
fi
hdiutil detach "$MOUNT"
[[ "$verified" = 1 ]] || { echo 'DMG payload mismatch' >&2; exit 1; }
mv "$TEMP" "$IMAGE"
shasum -a 256 "$IMAGE" > "$IMAGE.sha256"
echo "MAC_DMG_VERIFIED rid=$RID"
if [[ "${JWOO_DESKTOP_NATIVE_CANDIDATE:-0}" = 1 ]]; then
  [[ "${CI:-}" = true && "${RUNNER_ENVIRONMENT:-}" = github-hosted && "${JWOO_STAGE7_RELEASE:-0}" = 1 ]] || exit 1
  (cd "$ROOT"; "$NODE" "$ROOT/desktop/verify-native-candidate.mjs" "$STAGE" "$OUT/J-WOO Studio $RID candidate.app")
fi
if [[ "${JWOO_STAGE0_PACKAGE_POC:-0}" = 1 ]]; then
  bash "$ROOT/vocal-engine/stage0-package-mac.sh" "$STAGE"
fi

if [[ "${JWOO_STAGE3_PACKAGE_TEST:-0}" = 1 ]]; then
  "$STAGE/runtime/node" "$ROOT/vocal-engine/stage4-real-update.mjs" "$STAGE" --ci-stage4-update
  bash "$ROOT/vocal-engine/stage3-package-mac.sh" "$STAGE" "$OUT" "$RID"
fi
