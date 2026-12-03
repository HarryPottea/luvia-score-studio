#!/bin/bash
# Operator-only release preparation. Not run by CI, never publishes an artifact.
set -euo pipefail
[[ "$(uname -s)" = Darwin && "$#" = 5 && "$1" = --reviewed-candidate ]] || {
 echo "Usage: bash sign-reviewed-candidate.sh --reviewed-candidate INPUT.dmg EXPECTED_SHA256 OUTPUT.dmg NOTARY_KEYCHAIN_PROFILE" >&2; exit 2;
}
INPUT="$2"; EXPECTED="$3"; OUTPUT="$4"; PROFILE="$5"
IDENTITY="${JWOO_DEVELOPER_ID_APPLICATION:-}"
[[ "$IDENTITY" = "Developer ID Application: "* && -n "$PROFILE" && "$EXPECTED" =~ ^[a-f0-9]{64}$ && -f "$INPUT" && "$OUTPUT" = *.dmg && ! -e "$OUTPUT" ]] || { echo 'Missing verified input or Developer ID configuration' >&2; exit 2; }
[[ "$(shasum -a 256 "$INPUT" | awk '{print $1}')" = "$EXPECTED" ]] || { echo 'Candidate digest mismatch' >&2; exit 2; }
# Only use the operator's preconfigured keychain; no credentials in repository or logs.
security find-identity -v -p codesigning | grep -F "\"$IDENTITY\"" >/dev/null
ROOT="$(mktemp -d)"; MOUNT="$ROOT/mount"; mounted=0
trap 'if [[ "$mounted" = 1 ]]; then hdiutil detach "$MOUNT" >/dev/null || exit 1; fi; rm -rf "$ROOT"' EXIT
mkdir "$MOUNT" "$ROOT/image"
hdiutil attach -readonly -nobrowse -mountpoint "$MOUNT" "$INPUT"; mounted=1
APP="$ROOT/image/J-WOO Vocal Engine.app"
ditto "$MOUNT/J-WOO Vocal Engine.app" "$APP"
hdiutil detach "$MOUNT"; mounted=0
PAYLOAD="$APP/Contents/Helpers/JwooPayload"
[[ -f "$PAYLOAD/runtime/node" && -f "$PAYLOAD/engine/JwooRender" && -f "$APP/Contents/MacOS/JwooLauncher" ]]
# Frameworks or other nested bundles require individual reviewed signing rules.
if find "$PAYLOAD" -type d \( -name '*.framework' -o -name '*.app' -o -name '*.bundle' -o -name '*.xpc' \) -print -quit | grep -q .; then echo 'Nested code bundle requires review' >&2; exit 1; fi
cat > "$ROOT/node.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><true/></dict></plist>
PLIST
cat > "$ROOT/dotnet.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><true/><key>com.apple.security.cs.allow-unsigned-executable-memory</key><true/></dict></plist>
PLIST
# Explicitly sign every Mach-O payload from the inside out. Do not use --deep to sign.
while IFS= read -r -d '' f; do
 if ! file -b "$f" | grep -q 'Mach-O'; then continue; fi
 case "$f" in
  "$PAYLOAD/runtime/node") codesign --force --timestamp --options runtime --entitlements "$ROOT/node.plist" --sign "$IDENTITY" "$f";;
  "$PAYLOAD/engine/JwooRender") codesign --force --timestamp --options runtime --entitlements "$ROOT/dotnet.plist" --sign "$IDENTITY" "$f";;
  *) codesign --force --timestamp --options runtime --sign "$IDENTITY" "$f";;
 esac
 codesign --verify --strict "$f"
done < <(find "$PAYLOAD" -type f -print0)
codesign --force --timestamp --options runtime --sign "$IDENTITY" "$APP"
codesign --verify --deep --strict "$APP"
# Smoke the signed runtimes before submitting the app. The real signed install/render
# acceptance and native consent still need an independent clean-machine test.
"$PAYLOAD/runtime/node" --version
mkdir "$ROOT/signed-smoke"
JWOO_ENGINE_DATA="$ROOT/signed-smoke" JWOO_ENGINE_CACHE="$ROOT/signed-smoke/cache" "$PAYLOAD/engine/JwooRender" list
ln -s /Applications "$ROOT/image/Applications"
DMG="$ROOT/reviewed.dmg"
hdiutil create -volname 'J-WOO Vocal Engine' -srcfolder "$ROOT/image" -format UDZO "$DMG"
codesign --timestamp --sign "$IDENTITY" "$DMG"
# The explicit operator command authorizes submitting this reviewed DMG to Apple.
xcrun notarytool submit "$DMG" --keychain-profile "$PROFILE" --wait --output-format json > "$ROOT/notary-result.json"
[[ "$(plutil -extract status raw -o - "$ROOT/notary-result.json")" = Accepted ]]
xcrun stapler staple "$DMG"
xcrun stapler validate "$DMG"
codesign --verify --strict "$DMG"
hdiutil verify "$DMG"
spctl --assess --type open --context context:primary-signature -v "$DMG"
hdiutil attach -readonly -nobrowse -mountpoint "$MOUNT" "$DMG"; mounted=1
spctl --assess --type execute -v "$MOUNT/J-WOO Vocal Engine.app"
hdiutil detach "$MOUNT"; mounted=0
[[ ! -e "$OUTPUT" && ! -e "$OUTPUT.sha256" ]]
# No overwrite of an existing output; no upload to a distribution site.
(set -o noclobber; cat "$DMG" > "$OUTPUT")
shasum -a 256 "$OUTPUT" > "$OUTPUT.sha256"
echo 'NOTARIZATION_ACCEPTED_AND_STAPLED; clean-machine installed render and pairing still required'
