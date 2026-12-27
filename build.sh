#!/bin/sh
set -eu
cd "$(dirname "$0")"
root=".build/OpenSkydive Lab.app/Contents"
mkdir -p "$root/MacOS"
cat > "$root/Info.plist" <<'PLIST'
<plist version="1.0"><dict>
<key>CFBundleName</key><string>OpenSkydive Lab</string>
<key>CFBundleIdentifier</key><string>local.openskydive.lab</string>
<key>CFBundleExecutable</key><string>OpenSkydiveLab</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
PLIST
sdk="${SDKROOT:-$(xcrun --sdk macosx --show-sdk-path)}"
fallback="/Library/Developer/CommandLineTools/SDKs/MacOSX26.sdk"
# Some CLT installations pair Swift 6.3 with an incompatible newer SDK.
if [ -z "${SDKROOT:-}" ] && [ -d "$fallback" ] && swiftc --version | grep -q 'Swift version 6.3'; then
  sdk="$fallback"
fi
swiftc -sdk "$sdk" Lab.swift -o "$root/MacOS/OpenSkydiveLab"
codesign -fs - "$root/.."
