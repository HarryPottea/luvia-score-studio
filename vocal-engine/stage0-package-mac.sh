#!/bin/bash
set -euo pipefail
[[ "$CI" = true && "$JWOO_STAGE0_PACKAGE_POC" = 1 ]] || exit 1
STAGE="$1"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(mktemp -d "$RUNNER_TEMP/jwoo-package-poc.XXXXXXXX")"
ROOT="$(cd "$ROOT" && pwd -P)"
MOUNT="$ROOT/mount"
mounted=0
trap 'if [[ "$mounted" = 1 ]]; then hdiutil detach "$MOUNT" >/dev/null || exit 1; fi; rm -rf "$ROOT"' EXIT
APP="$ROOT/image/J-WOO Engine PoC.app"
PAYLOAD="$APP/Contents/Helpers/JwooPayload"
mkdir -p "$PAYLOAD" "$APP/Contents/MacOS" "$MOUNT" "$ROOT/installed"
for part in engine runtime src licenses vocal-engine package.json; do
  ditto "$STAGE/$part" "$PAYLOAD/$part"
done
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.jwoo.engine.package-poc</string>
<key>CFBundleName</key><string>J-WOO Engine PoC</string>
<key>CFBundleExecutable</key><string>JwooLauncher</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>5.1</string>
</dict></plist>
PLIST
plutil -lint "$APP/Contents/Info.plist"
xcrun swiftc "$HERE/Stage0Launcher.swift" -o "$APP/Contents/MacOS/JwooLauncher"
DMG="$ROOT/packaging-poc.dmg"
ok=0
for attempt in 1 2 3; do
  rm -f "$DMG"
  if hdiutil create -volname "J-WOO Engine PoC" -srcfolder "$ROOT/image" -format UDZO "$DMG" && hdiutil verify "$DMG"; then ok=1; break; fi
  if [[ "$attempt" != 3 ]]; then sleep 3; fi
done
[[ "$ok" = 1 ]]
hdiutil attach -readonly -nobrowse -mountpoint "$MOUNT" "$DMG"
mounted=1
INSTALLED="$ROOT/installed/J-WOO Engine PoC.app"
ditto "$MOUNT/J-WOO Engine PoC.app" "$INSTALLED"
hdiutil detach "$MOUNT"
mounted=0
diff -qr "$APP" "$INSTALLED"
export JWOO_ENGINE_DATA="$ROOT/profile" JWOO_ENGINE_CACHE="$ROOT/cache"
"$INSTALLED/Contents/MacOS/JwooLauncher" --ci-package-probe
printf 'keep me' > "$ROOT/profile/user-owned.txt"
before="$(shasum -a 256 "$ROOT/profile/user-owned.txt")"
rm -rf "$INSTALLED"
[[ ! -e "$INSTALLED" && "$(shasum -a 256 "$ROOT/profile/user-owned.txt")" = "$before" ]]
echo "PASS_STAGE0_MAC_APP_DMG_COPY_REMOVE arch=$(uname -m) profilePreserved=true releaseAuthorized=false"
