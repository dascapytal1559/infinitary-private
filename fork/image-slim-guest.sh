#!/bin/bash
# image-slim-guest.sh - runs inside the virtual Mac, from fork/image.sh, which
# passes PIN_XCODE and PIN_IOS_BUILDS from scripts/phone-pin.json. It removes
# what the fork's jobs never open: every simulator runtime the pin does not
# name, Flutter, the Android SDK, the Ruby and Dart caches, and Kiro.
set -euo pipefail
: "${PIN_XCODE:?}" "${PIN_IOS_BUILDS:?}"
# Appended, so whatever the login shell already resolves stays first.
export PATH="$PATH:/opt/homebrew/bin" HOMEBREW_NO_AUTO_UPDATE=1

# One line per runtime disk: identifier, "keep" or "drop", runtime identifier,
# build. Only an iOS build the pin names is kept: another platform's build
# number could read the same.
runtimes() {
  xcrun simctl runtime list -j | python3 -c '
import json, sys
keep = sys.argv[1].split()
for disk in json.load(sys.stdin).values():
    ios = disk["platformIdentifier"] == "com.apple.platform.iphonesimulator"
    verdict = "keep" if ios and disk["build"] in keep else "drop"
    print(disk["identifier"], verdict, disk["runtimeIdentifier"], disk["build"])
' "$PIN_IOS_BUILDS"
}

pinned_present() {
  local listed build
  test "$(xcodebuild -version | sed -n 's/^Xcode //p')" = "$PIN_XCODE" || {
    echo "Xcode $PIN_XCODE is not the one selected." >&2
    return 1
  }
  listed="$(xcrun simctl list runtimes available)"
  for build in $PIN_IOS_BUILDS; do
    grep -qF " - $build)" <<< "$listed" || {
      echo "The pinned iOS build $build is not available." >&2
      return 1
    }
  done
}

# Refuse before removing anything from an image the phone check could not use anyway.
pinned_present
df -k "$HOME"

before="$(runtimes)"
while read -r disk verdict runtime build; do
  [ "$verdict" = drop ] || continue
  echo "Removing $runtime ($build)"
  xcrun simctl runtime delete "$disk"
done <<< "$before"

# simctl answers before the disk image is gone.
for _ in $(seq 1 120); do
  left="$(runtimes)"
  grep -q ' drop ' <<< "$left" || break
  sleep "${SLIM_POLL_SECONDS:-5}"
done
left="$(runtimes)"
if grep ' drop ' <<< "$left" >&2; then
  echo "These simulator runtimes would not go." >&2
  exit 1
fi

# The dyld caches built for a removed runtime stay behind.
while read -r disk verdict runtime build; do
  [ "$verdict" = drop ] || continue
  sudo -n /bin/bash -c 'rm -rf /Library/Developer/CoreSimulator/Caches/dyld/*/"$1"' _ "$runtime.$build"
done <<< "$before"
xcrun simctl delete unavailable

if brew list --cask kiro-cli > /dev/null 2>&1; then
  brew uninstall --cask kiro-cli
fi
rm -rf "$HOME/flutter" "$HOME/android-sdk" "$HOME/.android" "$HOME/.rbenv" "$HOME/.pub-cache" "$HOME/.dart-tool"

pinned_present
xcrun simctl list runtimes
df -k "$HOME"
