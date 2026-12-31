#!/usr/bin/env bash
# Branch phone check for infinitary-fork (FORK.md, "Checks by day"):
# builds the iPhone/iPad app and its tests unsigned for iOS Simulator and runs
# the InfinitaryKit Swift package tests, with no simulator booted and no app or UI test run.
#
#   fork/check-phone-branch.sh                      always run build + SwiftPM tests
#   fork/check-phone-branch.sh --if-affected [--base <ref>]
#                                                   skip when no phone input changed since <ref> (default: main)
set -euo pipefail

usage() { sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; }
die() { printf 'check-phone-branch: %s\n' "$*" >&2; exit 1; }

IF_AFFECTED=0
BASE=main
while [ $# -gt 0 ]; do
  case "$1" in
    --if-affected) IF_AFFECTED=1 ;;
    --base)
      [ $# -ge 2 ] || die "--base needs a git ref"
      BASE=$2
      shift
      ;;
    -h | --help) usage; exit 0 ;;
    *) die "unknown argument: $1 (see --help)" ;;
  esac
  shift
done

[ "$(uname -s)" = Darwin ] || die "this builds the iOS app and runs only on a Mac"
for tool in git node swift xcodebuild; do
  command -v "$tool" >/dev/null || die "$tool is not on the search path"
done

repo="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"

if [ "$IF_AFFECTED" = 1 ]; then
  out="$(cd "$repo" && node scripts/affected-phone.ts --request --base "$BASE" --head HEAD --device iphone)"
  run_flag="$(printf '%s\n' "$out" | sed -n 's/^run=//p' | tail -n 1)"
  if [ "$run_flag" != true ]; then
    printf 'check-phone-branch: no phone input changed since %s; skipping.\n' "$BASE"
    exit 0
  fi
fi

build_root="$(mktemp -d "${TMPDIR:-/tmp}/infinitary-phone-branch.XXXXXX")"
trap 'rm -rf "$build_root"' EXIT

# Git holds none of the phone's generated files, which both builds below read.
printf '== Write the phone'\''s generated files\n'
(cd "$repo" && node scripts/generate-messages.ts --compiled && node scripts/phone-files.ts)

printf '== Swift package tests (InfinitaryKit)\n'
# Swift Testing starts every test at once, and the package's long tests alone can hold every worker thread, of which
# there is one for each processor: the rest then wait past their own time limits. Half the processors leaves them room.
processors="$(sysctl -n hw.ncpu)"
swift test \
  --package-path "$repo/ios/Infinitary/InfinitaryKit" \
  --scratch-path "$build_root/swift-build" \
  --experimental-maximum-parallelization-width "$((processors > 1 ? processors / 2 : 1))"

printf '== Build phone app and its tests for iOS Simulator (unsigned, no simulator booted)\n'
# build-for-testing, since a plain build compiles no test target and a test that no longer compiles stops every part of
# the iPhone simulator checks.
xcodebuild build-for-testing \
  -project "$repo/ios/Infinitary/Infinitary.xcodeproj" \
  -scheme Infinitary \
  -configuration Debug \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$build_root/DerivedData" \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=YES \
  CODE_SIGNING_ALLOWED=NO \
  COMPILER_INDEX_STORE_ENABLE=NO

app_bundle="$build_root/DerivedData/Build/Products/Debug-iphonesimulator/Infinitary.app"
[ -d "$app_bundle" ] || die "built app bundle not found at $app_bundle"

printf '== Check app bundle @rpath loads\n'
node "$(cd "$repo" && pwd -P)/scripts/phone-bundle-loads.ts" "$app_bundle"

printf 'check-phone-branch: Swift package tests and unsigned phone app and test build passed.\n'
