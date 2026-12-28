#!/usr/bin/env bash
# Builds the iPhone app from one commit of this repository under the captain's
# own identity (capytal.phoneapps.infinitary), archives it
# signed and uploads it for internal TestFlight testing (FORK.md, "The phone app").
#
#   fork/release-phone.sh                  build main, archive signed, upload
#   fork/release-phone.sh --ref <commit>   the same from another commit
#   fork/release-phone.sh --no-upload      the same, stopping before the upload
#   fork/release-phone.sh --check          archive unsigned, with no account or key; nothing uploaded
#
# Private config, shared with the phone-apps repository and the T3 Code fork
# (default ~/.config/phone-apps/release.env, or the path in PHONE_APPS_CONFIG):
#   APPLE_TEAM_ID=ABCDE12345
#   ASC_KEY_ID=XYZ123ABCD
#   ASC_ISSUER_ID=00000000-0000-0000-0000-000000000000
#   ASC_KEY_PATH=/Users/you/.appstoreconnect/private_keys/AuthKey_XYZ123ABCD.p8
#
# It builds in a fresh clone under $TMPDIR, with Xcode's build folder beside it,
# so the checkout it runs from never changes and runs at the same time share no
# build. It gives the clone's ios/ the fork's identity there: every
# com.getinfinitary.app becomes capytal.phoneapps.infinitary (the app, its
# .notifications and .widget parts, their keychain groups) and upstream's team
# Y44V95NP6K becomes APPLE_TEAM_ID. The display name stays upstream's
# "Infinitary", so the build installs over the app already on the phone.
# No upstream file is changed in the repository.
#
# Xcode signs the archive automatically through the App Store Connect key, as
# upstream's release does, so no Apple ID need be signed into Xcode: it
# registers the bundle ids and their push capability and makes the profiles.
# A development profile needs one iPhone registered to the team, and the
# team's Apple Development certificate in a keychain on the search list. The same key
# exports and uploads. It needs Go (for libtailscale, which upstream's release
# embeds), Node and Xcode. Each build gets an increasing build number from the UTC clock
# (YYYYMMDD.HHMMSS without leading zeros in the time); override with
# BUILD_NUMBER=... Output goes to ~/Library/Developer/phone-apps/infinitary-fork/<build>/,
# or under PHONE_APPS_BUILD_DIR, with one line per upload in releases.tsv beside it.
# An upload then removes the older <build> and check-<build> folders there, except one
# whose run is still going; a run that uploads nothing removes none.
set -euo pipefail

APP=infinitary-fork
BUNDLE_ID=capytal.phoneapps.infinitary
DISPLAY_NAME=Infinitary
UPSTREAM_BUNDLE_ID=com.getinfinitary.app
UPSTREAM_TEAM=Y44V95NP6K

usage() { sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; }
die() { printf 'release-phone: %s\n' "$*" >&2; exit 1; }
read_env() { # read_env <file> <key>: KEY=VALUE lines, without executing the file
  local line
  line="$(grep -E "^$2=" "$1" | tail -n 1 || true)"
  line="${line#*=}"
  line="${line%\"}"; line="${line#\"}"
  printf '%s' "$line"
}

MODE=release
UPLOAD=1
ref=main
while [ $# -gt 0 ]; do
  case "$1" in
    --check) MODE=check ;;
    --no-upload) UPLOAD=0 ;;
    --ref)
      [ $# -ge 2 ] || die "--ref needs a commit"
      ref=$2
      shift
      ;;
    -h | --help) usage; exit 0 ;;
    *) die "unknown argument: $1 (see --help)" ;;
  esac
  shift
done

[ "$(uname -s)" = Darwin ] || die "this builds the iPhone app and runs only on a Mac"
for tool in git go node pnpm xcodebuild perl; do
  command -v "$tool" >/dev/null || die "$tool is not on the search path"
done
if [[ "$MODE" == release ]]; then
  command -v gh >/dev/null || die "gh is not on the search path (needed to verify or run iPhone simulator screen checks)"
fi

repo="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
CONFIG="${PHONE_APPS_CONFIG:-$HOME/.config/phone-apps/release.env}"
APPLE_TEAM_ID=""
if [[ "$MODE" == release ]]; then
  [[ -f "$CONFIG" ]] || die "no private config at $CONFIG (see the top of this script)"
  APPLE_TEAM_ID="$(read_env "$CONFIG" APPLE_TEAM_ID)"
  ASC_KEY_ID="$(read_env "$CONFIG" ASC_KEY_ID)"
  ASC_ISSUER_ID="$(read_env "$CONFIG" ASC_ISSUER_ID)"
  ASC_KEY_PATH="$(read_env "$CONFIG" ASC_KEY_PATH)"
  ASC_KEY_PATH="${ASC_KEY_PATH/#\~/$HOME}"
  for v in APPLE_TEAM_ID ASC_KEY_ID ASC_ISSUER_ID ASC_KEY_PATH; do
    [[ -n "${!v}" ]] || die "$CONFIG must set $v"
  done
  [[ -f "$ASC_KEY_PATH" ]] || die "App Store Connect key not found at the configured ASC_KEY_PATH"
  case "$(cd "$(dirname "$ASC_KEY_PATH")" && pwd -P)/" in
    "$(cd "$repo" && pwd -P)/"*) die "the App Store Connect key must live outside the repository" ;;
  esac
  [[ -z "$(find "$ASC_KEY_PATH" -perm -g+r -o -perm -o+r 2>/dev/null)" ]] \
    || die "the App Store Connect key is readable by others; run: chmod 600 <key>"
elif [[ -f "$CONFIG" ]]; then
  # A check needs no account, but takes the team when the config names it, so it builds what a release builds.
  APPLE_TEAM_ID="$(read_env "$CONFIG" APPLE_TEAM_ID)"
fi
[[ -z "$APPLE_TEAM_ID" || "$APPLE_TEAM_ID" =~ ^[A-Z0-9]{10}$ ]] || die "APPLE_TEAM_ID must be ten capital letters or digits"

commit="$(git -C "$repo" rev-parse --verify --quiet "${ref}^{commit}")" || die "no commit named $ref"
COMMIT="${commit:0:12}"
# The phone's version is upstream's newest stable tag under the commit, the
# version the fork's desktop build of the same commit reports (fork/go-live.sh).
tag="$(git -C "$repo" describe --tags --abbrev=0 --match 'v[0-9]*' --exclude 'v*-*' "$commit")" \
  || die "no stable upstream tag (vX.Y.Z) is under $ref"
VERSION="${tag#v}"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "$tag is not a stable version tag"
if [[ -z "${BUILD_NUMBER:-}" ]]; then
  NOW="$(date -u +%Y%m%d.%H%M%S)"
  BUILD_NUMBER="${NOW%%.*}.$((10#${NOW##*.}))"
fi
[[ "$BUILD_NUMBER" =~ ^[0-9]+(\.[0-9]+){0,2}$ ]] || die "BUILD_NUMBER must be up to three dot-separated integers"

OUT_ROOT="${PHONE_APPS_BUILD_DIR:-$HOME/Library/Developer/phone-apps}"
OUT="$OUT_ROOT/$APP/$BUILD_NUMBER"
[[ "$MODE" == check ]] && OUT="$OUT_ROOT/$APP/check-$BUILD_NUMBER"
mkdir -p "${OUT%/*}"
# Without -p, so that of two runs started in one second only one takes the build number.
mkdir "$OUT" || die "another run already took build $BUILD_NUMBER; run this again, or give another BUILD_NUMBER"
LOG="$OUT/build.log"
# Held open until this run ends, so that an upload finishing meanwhile sees this folder is in use and leaves it.
exec 9>> "$LOG"
step() { printf '\n== %s\n' "$*" | tee -a "$LOG"; }
run() { "$@" >> "$LOG" 2>&1 || { tail -n 40 "$LOG" >&2; die "failed: $1 (full log: $LOG)"; }; }

# A leftover that will not go must not fail a run whose build is already uploaded.
remove() { # remove <what it is> <folder>
  if rm -rf "$2"; then step "removed $1 ${2##*/}"; else step "could not remove $1 $2"; fi
}

build_root="$(mktemp -d "${TMPDIR:-/tmp}/infinitary-fork-phone.XXXXXX")"
# Xcode assembles an export in a folder of about 270 MB in the account's temporary folder, whatever TMPDIR says, and
# leaves it there. Another run's may sit beside it, so only the log bundle this run's Xcode names tells which is ours.
remove_export_folder() {
  local bundle name
  bundle="$(sed -n 's/.*Created bundle at path "\(.*\.xcdistributionlogs\)".*/\1/p' "$LOG")"
  [[ -f "$bundle/IDEDistributionPipeline.log" ]] || return 0
  grep -oE 'XcodeDistPipeline\.~~~[A-Za-z0-9]+' "$bundle/IDEDistributionPipeline.log" | sort -u | while IFS= read -r name; do
    remove "the export's folder" "${bundle%/*}/$name"
  done || true
}
trap 'rm -rf "$build_root"; remove_export_folder' EXIT
src="$build_root/src"

step "$APP $MODE: version $VERSION build $BUILD_NUMBER from $(git -C "$repo" log -1 --format='%h %s' "$commit")"
if [[ "$MODE" == release ]]; then
  step "verifying or running iPhone simulator screen checks for $COMMIT"
  run node "$repo/fork/phone-release-check.ts" --commit "$commit" --repo-dir "$repo"
fi
git clone --quiet --shared --no-checkout "$repo" "$src"
git -C "$src" checkout --quiet --detach "$commit"

# Git holds none of the phone's generated files, so the build copy writes them, before the renaming below, which reads
# them too (docs/testing/phone-files.md). The generators need no package's install script.
step "writing the phone's generated files"
run env INFINITARY_PHONE_FILES=skip pnpm -C "$src" install --frozen-lockfile --ignore-scripts
run bash -c 'cd "$1" && node scripts/generate-messages.ts --compiled && node scripts/phone-files.ts' _ "$src"

step "giving the build copy the fork's identity"
# Every text file of the phone that names upstream's bundle id or team.
rewrite() { # rewrite <perl substitution> <fixed string to find>
  local files
  files="$(git -C "$src" grep -lIF --untracked --no-exclude-standard "$2" -- ios || true)"
  [[ -z "$files" ]] || (cd "$src" && tr '\n' '\0' <<< "$files" | xargs -0 perl -pi -e "$1")
}
rewrite "s/\\Q$UPSTREAM_BUNDLE_ID\\E(?![A-Za-z0-9-])/$BUNDLE_ID/g" "$UPSTREAM_BUNDLE_ID"
[[ -z "$APPLE_TEAM_ID" ]] || rewrite "s/\\b$UPSTREAM_TEAM\\b/$APPLE_TEAM_ID/g" "$UPSTREAM_TEAM"
named="$(git -C "$src" grep --untracked --no-exclude-standard -lF '<key>CFBundleDisplayName</key>' -- 'ios/*.plist' | wc -l | tr -d ' ' || true)"
[[ "$named" -gt 0 ]] || die "no part of the phone names a display name"
left="$(git -C "$src" grep --untracked --no-exclude-standard -lIE "${UPSTREAM_BUNDLE_ID//./\\.}([^A-Za-z0-9-]|$)" -- ios || true)"
[[ -z "$left" ]] || die "upstream's bundle id is still named in: $left"
if [[ -n "$APPLE_TEAM_ID" ]]; then
  left="$(git -C "$src" grep --untracked --no-exclude-standard -lIw "$UPSTREAM_TEAM" -- ios || true)"
  [[ -z "$left" ]] || die "upstream's team is still named in: $left"
else
  step "no APPLE_TEAM_ID in $CONFIG: the check keeps upstream's team in the keychain group names"
fi
step "renamed $BUNDLE_ID, team ${APPLE_TEAM_ID:-$UPSTREAM_TEAM}; $named parts keep upstream's display name \"$DISPLAY_NAME\""

step "making the build copy push straight from the computer"
# The fork's relay path cannot reach this app (FORK.md, "The phone app"), so the copy hands its computer the push
# address with no relay grant, and takes the Time Sensitive Notifications capability a priority card's push needs.
kit="$src/ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhonePush.swift"
perl -pi -e 's/^(\s*public static let direct = )false$/${1}true/' "$kit"
grep -qE '^\s*public static let direct = true$' "$kit" || die "the phone's direct switch was not found to turn on"
ents="$src/ios/Infinitary/Infinitary.entitlements"
perl -0pi -e 's#(<key>aps-environment</key>)#<key>com.apple.developer.usernotifications.time-sensitive</key><true/>\n$1#' "$ents"
# PlistBuddy, since plutil reads the dots of this key as a path.
[[ "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.developer.usernotifications.time-sensitive' "$ents" 2>/dev/null)" == true ]] \
  || die "the app's entitlements lack Time Sensitive Notifications"

step "building libtailscale for iOS, as upstream's release embeds it"
run bash "$src/scripts/build-phone-tailscale.sh" --out "$build_root/libtailscale" --target ios

AUTH=()
[[ "$MODE" == check ]] || AUTH=(-allowProvisioningUpdates -authenticationKeyPath "$ASC_KEY_PATH"
  -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
ARCHIVE="$OUT/Infinitary.xcarchive"
ARCHIVE_ARGS=(archive -project "$src/ios/Infinitary/Infinitary.xcodeproj" -scheme Infinitary
  -configuration Release -destination 'generic/platform=iOS'
  -derivedDataPath "$build_root/DerivedData" -archivePath "$ARCHIVE"
  -disableAutomaticPackageResolution -onlyUsePackageVersionsFromResolvedFile
  MARKETING_VERSION="$VERSION" CURRENT_PROJECT_VERSION="$BUILD_NUMBER" COMPILER_INDEX_STORE_ENABLE=NO
  "LIBRARY_SEARCH_PATHS=\$(inherited) \"$build_root/libtailscale\""
  "OTHER_LDFLAGS=\$(inherited) -ltailscale_ios -lresolv"
  "SWIFT_ACTIVE_COMPILATION_CONDITIONS=\$(inherited) INFINITARY_LIBTAILSCALE")
if [[ "$MODE" == check ]]; then
  step "archiving for devices, unsigned"
  run xcodebuild "${ARCHIVE_ARGS[@]}" CODE_SIGNING_ALLOWED=NO
else
  step "archiving for devices, signed (automatic signing through the App Store Connect key)"
  run xcodebuild "${ARCHIVE_ARGS[@]}" "${AUTH[@]}" DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CODE_SIGN_STYLE=Automatic
fi

step "checking the archive's identity"
APP_BUNDLE="$ARCHIVE/Products/Applications/Infinitary.app"
[[ -d "$APP_BUNDLE" ]] || die "the archive holds no Infinitary.app"
plist_value() { /usr/libexec/PlistBuddy -c "Print :$2" "$1/Info.plist" 2>/dev/null || true; }
[[ "$(plist_value "$APP_BUNDLE" CFBundleIdentifier)" == "$BUNDLE_ID" ]] || die "the app is not $BUNDLE_ID"
[[ "$(plist_value "$APP_BUNDLE" CFBundleDisplayName)" == "$DISPLAY_NAME" ]] || die "the app is not named $DISPLAY_NAME"
parts=0
for bundle in "$APP_BUNDLE" "$APP_BUNDLE"/PlugIns/*.appex; do
  name="$(basename "$bundle")"
  id="$(plist_value "$bundle" CFBundleIdentifier)"
  [[ "$id" == "$BUNDLE_ID" || "$id" == "$BUNDLE_ID".* ]] || die "$name is $id, not under $BUNDLE_ID"
  [[ "$(plist_value "$bundle" CFBundleShortVersionString)" == "$VERSION" ]] || die "$name is not version $VERSION"
  [[ "$(plist_value "$bundle" CFBundleVersion)" == "$BUILD_NUMBER" ]] || die "$name is not build $BUILD_NUMBER"
  parts=$((parts + 1))
done
[[ "$parts" -ge 3 ]] || die "the archive holds $parts parts, not the app with its notification and widget parts"
# Nothing compiled in may still name upstream's identity, such as a keychain group a Swift constant holds.
left="$(grep -rlaE "${UPSTREAM_BUNDLE_ID//./\\.}([^A-Za-z0-9-]|$)" "$APP_BUNDLE" || true)"
[[ -z "$left" ]] || die "the archive still names $UPSTREAM_BUNDLE_ID in: $left"
if [[ -n "$APPLE_TEAM_ID" ]]; then
  left="$(grep -rlaw "$UPSTREAM_TEAM" "$APP_BUNDLE" || true)"
  [[ -z "$left" ]] || die "the archive still names team $UPSTREAM_TEAM in: $left"
fi

step "checking that the app finds every library its archive carries, as upstream's release does"
# By the clone's real path: reached through a link, as macOS's own temporary folder is, the script takes itself for
# an import, checks nothing and ends well.
run node "$(cd "$src" && pwd -P)/scripts/phone-bundle-loads.ts" "$APP_BUNDLE"

step "checking how deeply the app's view types nest, which the phone's 1 MB main-thread stack bounds"
run node "$(cd "$src" && pwd -P)/fork/phone-type-depth.ts" "$ARCHIVE"

if [[ "$MODE" == release ]]; then
  step "checking the signed parts' entitlements"
  # The keychain groups the phone's code names, which the app must hold.
  named_groups="$(git -C "$src" grep -hoE "\"$APPLE_TEAM_ID\\.${BUNDLE_ID//./\\.}[A-Za-z0-9.-]*\"" -- 'ios/*.swift' \
    ':!ios/*/Tests/*' ':!ios/*Tests/*' | tr -d '"' | sort -u)"
  [[ -n "$named_groups" ]] || die "the phone's code names no keychain group under $APPLE_TEAM_ID.$BUNDLE_ID"
  for bundle in "$APP_BUNDLE" "$APP_BUNDLE"/PlugIns/*.appex; do
    name="$(basename "$bundle")"
    ents="$OUT/$name.entitlements.plist"
    codesign -d --entitlements - --xml "$bundle" > "$ents" 2>/dev/null && [[ -s "$ents" ]] \
      || die "$name is not signed with entitlements"
    groups="$(plutil -extract keychain-access-groups json -o - "$ents" 2>/dev/null | tr -d '[]"' | tr ',' '\n' || true)"
    while IFS= read -r group; do
      [[ -z "$group" || "$group" == "$APPLE_TEAM_ID.$BUNDLE_ID"* ]] || die "$name holds keychain group $group"
    done <<< "$groups"
    if [[ "$bundle" == "$APP_BUNDLE" ]]; then
      plutil -extract aps-environment raw "$ents" >/dev/null 2>&1 || die "$name lacks the push entitlement"
      [[ "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.developer.usernotifications.time-sensitive' "$ents" 2>/dev/null)" == true ]] \
        || die "$name lacks the Time Sensitive Notifications entitlement"
      while IFS= read -r group; do
        grep -qxF "$group" <<< "$groups" || die "$name lacks the keychain group $group its code names"
      done <<< "$named_groups"
    fi
  done
fi

if [[ "$MODE" == check ]]; then
  step "check passed: $BUNDLE_ID version $VERSION build $BUILD_NUMBER, parts: \
$(find "$APP_BUNDLE/PlugIns" -maxdepth 1 -name '*.appex' -exec basename {} \; | tr '\n' ' '); output in $OUT"
  exit 0
fi
if [[ "$UPLOAD" == 0 ]]; then
  step "signed archive passed: $BUNDLE_ID version $VERSION build $BUILD_NUMBER; not uploaded; output in $OUT"
  exit 0
fi

cat > "$OUT/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>testFlightInternalTestingOnly</key><true/>
  <key>teamID</key><string>$APPLE_TEAM_ID</string>
  <key>signingStyle</key><string>automatic</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
  <key>stripSwiftSymbols</key><true/>
  <key>uploadSymbols</key><true/>
</dict>
</plist>
PLIST

step "exporting and uploading to App Store Connect (internal TestFlight only)"
run xcodebuild -exportArchive -archivePath "$ARCHIVE" -exportOptionsPlist "$OUT/ExportOptions.plist" \
  -exportPath "$OUT/export" "${AUTH[@]}"

UPLOADED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
REFRESH_BY="$(date -u -v+60d +%Y-%m-%d)"
EXPIRES="$(date -u -v+90d +%Y-%m-%d)"
cat > "$OUT/release.json" <<JSON
{
  "app": "$APP",
  "bundleId": "$BUNDLE_ID",
  "version": "$VERSION",
  "build": "$BUILD_NUMBER",
  "commit": "$COMMIT",
  "uploadedAt": "$UPLOADED",
  "refreshBy": "$REFRESH_BY",
  "expiresAround": "$EXPIRES",
  "distribution": "internal TestFlight only"
}
JSON
[[ -f "$OUT_ROOT/releases.tsv" ]] || printf 'uploadedAt\tapp\tversion\tbuild\tcommit\trefreshBy\texpiresAround\n' > "$OUT_ROOT/releases.tsv"
printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$UPLOADED" "$APP" "$VERSION" "$BUILD_NUMBER" "$COMMIT" "$REFRESH_BY" "$EXPIRES" >> "$OUT_ROOT/releases.tsv"

step "uploaded $BUNDLE_ID $VERSION ($BUILD_NUMBER) from $COMMIT"
for old in "$OUT_ROOT/$APP"/*; do
  build="${old##*/}"
  build="${build#check-}"
  [[ -d "$old" && "$build" =~ ^[0-9]+(\.[0-9]+){0,2}$ && "$build" != "$BUILD_NUMBER" ]] || continue
  # As versions, since the time in a build number has no leading zeros: 20261225.72012 comes before 20261225.105413.
  printf '%s\n' "$build" "$BUILD_NUMBER" | sort -CV || continue
  [[ -z "$(/usr/sbin/lsof -t -- "$old/build.log" 2>/dev/null)" ]] || continue
  remove "the older build" "$old"
done
echo "App Store Connect now processes it (usually minutes); the internal group gets it from TestFlight."
echo "Ship a fresh build by $REFRESH_BY; this one expires around $EXPIRES."
echo "Release record: $OUT/release.json"
