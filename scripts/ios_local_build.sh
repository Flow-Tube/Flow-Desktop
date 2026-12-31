#!/bin/zsh -l
# Builds Flow for iOS on a Mac without `tauri ios build`, which wants a simulator runtime for the exact
# SDK of the installed Xcode. Run it in a copy of the repository: it applies the iOS port to the files.
#
#   scripts/ios_local_build.sh device      an unsigned out/Flow-iOS.ipa, as the workflow makes it
#   scripts/ios_local_build.sh simulator   Flow.app for the simulator, with an inspectable web view
#
# DERIVED_DATA picks where Xcode builds (default: ./dd).
set -e
set -o pipefail
target=${1:?device or simulator}
cd "${0:A:h}/.."
root=$PWD
derived=${DERIVED_DATA:-$root/dd}
case $target in
  device) triple=aarch64-apple-ios sdk=iphoneos destination='generic/platform=iOS' ;;
  simulator) triple=aarch64-apple-ios-sim sdk=iphonesimulator destination='generic/platform=iOS Simulator' ;;
  *) echo "device or simulator?"; exit 2 ;;
esac
[ -f ~/.cargo/env ] && source ~/.cargo/env

echo "== port"
scripts/ios_apply_port.sh > port.log 2>&1 || { tail -5 port.log; exit 1; }
grep SKIPPED port.log || true
if [ $target = simulator ]; then
  perl -pi -e 's/^tauri = \{ version = "2", features = \[/tauri = { version = "2", features = ["devtools", /' src-tauri/Cargo.toml
fi
pnpm install --frozen-lockfile > /dev/null
rm -rf src-tauri/gen/apple
CI=true pnpm tauri ios init --ci > init.log 2>&1 || { tail -20 init.log; exit 1; }
export FLOW_IOS_BUILD_SHA="${FLOW_IOS_BUILD_SHA:-$(git rev-parse --short HEAD 2>/dev/null || true)}"
python3 scripts/ios_info_plist.py merge
python3 scripts/ios_app_icons.py
python3 scripts/ios_carplay_xcode.py
python3 scripts/ios_unsigned_project.py --prebuilt

echo "== frontend"
pnpm build > vite.log 2>&1 || { tail -30 vite.log; exit 1; }

echo "== rust"
export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 CARGO_PROFILE_RELEASE_PANIC=unwind
export IPHONEOS_DEPLOYMENT_TARGET=15.0
# Panic messages name source files: without the home folder, which says who built the app.
(cd src-tauri && cargo build --lib --release --target $triple --features tauri/custom-protocol \
  --config "build.rustflags=['--remap-path-prefix=$HOME=/build']" > $root/rust.log 2>&1) \
  || { sed $'s/\x1b\\[[0-9;]*m//g' rust.log | grep -E '^error' -A12 | head -120; exit 1; }
mkdir -p src-tauri/gen/apple/Externals/arm64/release
cp src-tauri/target/$triple/release/libflow_desktop_lib.a src-tauri/gen/apple/Externals/arm64/release/libapp.a

echo "== xcode"
linker=()
if [ $target = simulator ]; then
  # A simulator reads an app's rights from its binary; without these the keychain, and sync with it, refuses.
  # The app and its widgets each have a file of their own, named after the product.
  for product in Flow:dev.redshark.flow FlowWidgetExtension:dev.redshark.flow.widget; do
    cat > simulator-${product%%:*}.entitlements <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>application-identifier</key>
  <string>SIMULATOR.${product#*:}</string>
  <key>keychain-access-groups</key>
  <array>
    <string>SIMULATOR.${product#*:}</string>
  </array>
  <key>com.apple.security.application-groups</key>
  <array>
    <string>group.dev.redshark.flow</string>
  </array>
</dict>
</plist>
PLIST
  done
  linker=("OTHER_LDFLAGS=\$(inherited) -Wl,-sectcreate,__TEXT,__entitlements,$root/simulator-\$(PRODUCT_NAME).entitlements")
fi
(cd src-tauri/gen/apple && xcodebuild -project flow.xcodeproj -scheme flow_iOS -configuration release -sdk $sdk \
  -destination $destination ARCHS=arm64 ONLY_ACTIVE_ARCH=YES -derivedDataPath $derived $linker build > $root/xcode.log 2>&1) \
  || { grep -E 'error:|^Undefined|^ld:|referenced from|BUILD FAILED' xcode.log | tail -30; exit 1; }
app=$(find $derived -name '*.app' -path "*$sdk*" -maxdepth 5 | head -1)
python3 scripts/ios_info_plist.py check $app
if [ $target = device ]; then
  # The debug symbols name the object files by their full path.
  binaries=($app/Flow $app/PlugIns/FlowWidgetExtension.appex/FlowWidgetExtension)
  xcrun strip -S $binaries
  if grep -qaF "$HOME" $binaries; then echo "the app names this Mac's home folder"; exit 1; fi
  python3 scripts/ios_carplay_xcode.py sign $app
  rm -rf out && mkdir -p out/Payload
  cp -R $app out/Payload/
  (cd out && zip -qry Flow-iOS.ipa Payload)
  ls -lh out/Flow-iOS.ipa
fi
echo "BUILD-DONE $app"
