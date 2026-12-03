#!/bin/bash
set -euo pipefail
[[ "$CI" = true && "$JWOO_STAGE3_PACKAGE_TEST" = 1 && "$RUNNER_ENVIRONMENT" = github-hosted ]] || exit 1
STAGE="$1"; OUT="$2"; RID="$3"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(mktemp -d "$RUNNER_TEMP/jwoo-stage3.XXXXXXXX")"; ROOT="$(cd "$ROOT" && pwd -P)"
MOUNT="$ROOT/mount"; mounted=0
trap 'if [[ "$mounted" = 1 ]]; then hdiutil detach "$MOUNT" >/dev/null || exit 1; fi; rm -rf "$ROOT"' EXIT
APP="$ROOT/image/J-WOO Vocal Engine.app"; PAYLOAD="$APP/Contents/Helpers/JwooPayload"
mkdir -p "$PAYLOAD" "$APP/Contents/MacOS" "$MOUNT" "$ROOT/installed"
for part in engine runtime src licenses vocal-engine package.json; do ditto "$STAGE/$part" "$PAYLOAD/$part"; done
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.jwoo.vocal-engine.51</string>
<key>CFBundleName</key><string>J-WOO Vocal Engine</string>
<key>CFBundleExecutable</key><string>JwooLauncher</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>51</string>
<key>CFBundleShortVersionString</key><string>5.1</string>
<key>LSMinimumSystemVersion</key><string>12.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
plutil -lint "$APP/Contents/Info.plist"
xcrun swiftc "$HERE/DesktopLauncher.swift" -o "$APP/Contents/MacOS/JwooLauncher"
PRIVATE_MAC="${JWOO_STAGE1_PRIVATE_MAC:-0}"
if [[ "$PRIVATE_MAC" = 1 ]]; then
 # Private-use ad hoc signatures: no Apple identity, timestamp, or notarization.
 # Preserve already-valid nested signatures; sign invalid/unsigned Mach-O files
 # individually. No Gatekeeper override, quarantine removal, or system settings.
 while IFS= read -r -d '' f; do
  if file -b "$f" | grep -q 'Mach-O'; then
   if ! codesign --verify --strict "$f" >/dev/null 2>&1; then
    codesign --force --sign - --timestamp=none "$f"
   fi
   codesign --verify --strict "$f"
  fi
 done < <(find "$PAYLOAD" -type f -print0)
 codesign --force --sign - --timestamp=none "$APP"
 codesign --verify --deep --strict "$APP"
 codesign -dvv "$APP" 2>&1 | grep -q 'Signature=adhoc'
 echo 'PASS_JWOO_PRIVATE_MAC_ADHOC_BUILD notarized=false gatekeeperApproval=NOT_TESTED'
fi
ln -s /Applications "$ROOT/image/Applications"
DMG="$OUT/J-WOO-5.1-Setup-$RID-candidate.dmg"
ok=0
for attempt in 1 2 3; do
 rm -f "$ROOT/package.dmg"
 if hdiutil create -volname "J-WOO Vocal Engine 5.1" -srcfolder "$ROOT/image" -format UDZO "$ROOT/package.dmg" && hdiutil verify "$ROOT/package.dmg"; then ok=1; break; fi
 if [[ "$attempt" != 3 ]]; then sleep 3; fi
done
[[ "$ok" = 1 ]]
hdiutil attach -readonly -nobrowse -mountpoint "$MOUNT" "$ROOT/package.dmg"; mounted=1
INSTALLED="$ROOT/installed/J-WOO Vocal Engine.app"
ditto "$MOUNT/J-WOO Vocal Engine.app" "$INSTALLED"
[[ -L "$MOUNT/Applications" && "$(readlink "$MOUNT/Applications")" = /Applications ]]
hdiutil detach "$MOUNT"; mounted=0
diff -qr "$APP" "$INSTALLED"
if [[ "$PRIVATE_MAC" = 1 ]]; then
 codesign --verify --deep --strict "$INSTALLED"
 # Verify a copied, deliberately altered sealed resource fails the signature.
 TAMPER="$ROOT/tamper.app"; ditto "$INSTALLED" "$TAMPER"
 printf '\n' >> "$TAMPER/Contents/Helpers/JwooPayload/package.json"
 if codesign --verify --deep --strict "$TAMPER" >/dev/null 2>&1; then
  echo 'Private bundle tamper gate failed' >&2; exit 1
 fi
 echo 'PASS_JWOO_PRIVATE_MAC_TAMPER_GATE installedSignature=true tamperedRejected=true notarized=false'
fi
export JWOO_STAGE3_TEST_ROOT="$ROOT" JWOO_STAGE5_E2E=1
probe(){ if "$INSTALLED/Contents/MacOS/JwooLauncher" --ci-package-probe; then return 0; fi; if [[ -f "$ROOT/probe-failure.json" ]]; then printf "JWOO_CI_DIAG "; cat "$ROOT/probe-failure.json"; printf "\n"; fi; return 1; }
probe
grep -q PASS_STAGE3_INSTALLED_MANAGED_BRIDGE "$ROOT/probe-result.json"
printf 'keep me' > "$ROOT/profile/user-owned.txt"
before="$(shasum -a 256 "$ROOT/profile/bridge.key")"
"$STAGE/runtime/node" "$HERE/stage5-update-fixture.mjs" "$INSTALLED/Contents/Helpers/JwooPayload" "$ROOT" --ci-signed-fallback
export JWOO_STAGE5_UPDATE_TEST=1
probe
unset JWOO_STAGE5_UPDATE_TEST
grep -q PASS_STAGE5_SIGNED_BOOT_FALLBACK "$ROOT/profile/e2e-update-fallback.json"
"$STAGE/runtime/node" -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));if(a.failedVersion!==53||a.restoredVersion!==52||a.highest!==53||a.actualLaunch!==true)process.exit(1)' "$ROOT/profile/e2e-update-fallback.json"
echo "PASS_STAGE5_SIGNED_BOOT_FALLBACK platform=darwin arch=$(uname -m) failedVersion=53 restoredVersion=52 actualLaunch=true testKeyOnly=true"
[[ "$(shasum -a 256 "$ROOT/profile/bridge.key")" = "$before" ]]
grep -q PASS_STAGE5_INSTALLED_NATIVE_E2E "$ROOT/profile/e2e-final.json"
echo "PASS_STAGE5_INSTALLED_NATIVE_E2E platform=darwin arch=$(uname -m) restart=true actualNative=true revoked=true registryPreserved=true osPrompt=NOT_TESTED"
rm -rf "$INSTALLED"
[[ ! -e "$INSTALLED" && "$(cat "$ROOT/profile/user-owned.txt")" = 'keep me' && "$(shasum -a 256 "$ROOT/profile/bridge.key")" = "$before" ]]
mv "$ROOT/package.dmg" "$DMG"
# A sidecar detects corruption; it is not an authenticated publisher signature.
(cd "$OUT" && shasum -a 256 "$(basename "$DMG")" > "$(basename "$DMG").sha256" && shasum -a 256 -c "$(basename "$DMG").sha256")
if [[ "$PRIVATE_MAC" = 1 ]]; then echo 'PASS_JWOO_PRIVATE_MAC_PACKAGE adhoc=true digest=true installedNative=true notarized=false gatekeeperApproval=NOT_TESTED releaseAuthorized=false'; fi
echo "PASS_STAGE3_MAC_INSTALLER rid=$RID installedLaunch=true auth=true catalog=true restart=true profilePreserved=true releaseAuthorized=false"
