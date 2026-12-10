#!/usr/bin/env bash
# Builds Infinitary from one commit of this repository with upstream's own
# identity, turns its updater off, signs it with the captain's Apple
# Development certificate, and installs it over /Applications/Infinitary.app.
# Over the stock app it first sets the stock data and app aside, so the fork
# starts blank; over a fork build it keeps a copy of both (FORK.md).
#
#   fork/go-live.sh                      build main, sign it, install it
#   fork/go-live.sh --ref <commit>       the same from another commit
#   fork/go-live.sh --build-only [--ref <commit>]
#                                        build and sign only; prints the app's path
#
# It builds in a fresh clone under $TMPDIR, so the checkout it runs from is
# never changed, and refuses to touch the installed app or its data while any
# copy of Infinitary runs, the windowless background copy included.
set -euo pipefail

INSTALL_PATH="/Applications/Infinitary.app"
DATA_DIR="$HOME/Library/Application Support/infinitary"
# The background copy's launchd label (src/shared/codeNames.ts, `runLabelOf`).
RUN_LABEL="com.getinfinitary.infinitary.run"
# The captain's Apple Development certificate, the one his T3 Code fork is signed with.
SIGN_IDENTITY="9B1EEBEB13B7CB27C4D91C2F443009E70212BF77"

say() { printf 'go-live: %s\n' "$*"; }
fail() {
  printf 'go-live: %s\n' "$*" >&2
  exit 1
}

usage() {
  sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
}

ref=main
build_only=0
while [ $# -gt 0 ]; do
  case "$1" in
    --build-only) build_only=1 ;;
    --ref)
      [ $# -ge 2 ] || fail "--ref needs a commit"
      ref=$2
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *) fail "unknown argument: $1 (see --help)" ;;
  esac
  shift
done

[ "$(uname -s)" = Darwin ] || fail "this builds the macOS app and runs only on a Mac"

# Whether Infinitary runs: any process from the installed bundle (the window,
# its helpers, or the background copy launchd keeps after the window quits;
# a process's command line starts with its executable's path, which a search
# never does), or any copy anywhere holding the data folder's single-instance
# lock, Chromium's `SingletonLock` link to `<host>-<pid>`.
infinitary_running() {
  if ps -axo command= | awk -v prefix="${INSTALL_PATH}/Contents/" \
    'substr($0, 1, length(prefix)) == prefix { found = 1 } END { exit !found }'; then
    return 0
  fi
  local lock
  lock=$(readlink "$DATA_DIR/SingletonLock" 2>/dev/null) || return 1
  kill -0 "${lock##*-}" 2>/dev/null
}

refuse_if_running() {
  if infinitary_running; then
    printf 'go-live: Infinitary is running, so nothing was copied or replaced.\n' >&2
    printf 'go-live: Quit it and stop its background copy (Settings > General > Stop,\n' >&2
    printf 'go-live: or: launchctl bootout gui/%s/%s), then run this again.\n' "$(id -u)" "$RUN_LABEL" >&2
    exit 1
  fi
}

# Refuse before spending a build on an install that cannot happen.
[ "$build_only" = 1 ] || refuse_if_running

repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
commit=$(git -C "$repo" rev-parse --verify --quiet "${ref}^{commit}") || fail "no commit named $ref"
# The version the app reports is upstream's newest stable tag under the commit,
# stamped as upstream's release workflow stamps it; package.json's own version
# names no release.
tag=$(git -C "$repo" describe --tags --abbrev=0 --match 'v[0-9]*' --exclude 'v*-*' "$commit") ||
  fail "no stable upstream tag (vX.Y.Z) is under $ref"
version=${tag#v}
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "$tag is not a stable version tag"

for tool in node pnpm go codesign xattr; do
  command -v "$tool" >/dev/null || fail "$tool is not on the search path"
done
security find-identity -v -p codesigning | grep -q "$SIGN_IDENTITY" ||
  fail "the signing certificate $SIGN_IDENTITY is not in the keychain"

build_root=$(mktemp -d "${TMPDIR:-/tmp}/infinitary-fork-build.XXXXXX")
keep_build=0
cleanup() {
  if [ "$keep_build" = 0 ]; then
    rm -rf "$build_root"
  fi
}
trap cleanup EXIT

src="$build_root/src"
say "building $version from $(git -C "$repo" log -1 --format='%h %s' "$commit")"
git clone --quiet --shared --no-checkout "$repo" "$src"
git -C "$src" checkout --quiet --detach "$commit"

# Exactly what upstream's lockfile pins, each package checked against the
# lockfile's integrity hash, and nothing resolved fresh. The captain's
# seven-day wait governs choosing a version, not installing a pinned one.
say "installing packages"
pnpm -C "$src" install --frozen-lockfile

# The steps of package.json's `package:mac`, in its order (keep them in step),
# packaged with upstream's own identity from electron-builder.yml as the
# release workflow packages it: its version stamped, nothing published, and no
# signing by electron-builder, which would otherwise sign with upstream's
# Developer ID hook. The bundle is signed below instead.
say "building the app"
(
  cd "$src"
  node scripts/generate-messages.ts --compiled
  node scripts/build-tailscale.ts
  pnpm exec electron-vite build
  node scripts/generate-self-source.mjs
  node scripts/release-notes.ts generate --dev --out packaging/generated/release-notes.json
  pnpm exec electron-builder --mac dir --universal --publish never \
    -c.extraMetadata.version="$version" \
    -c.mac.bundleShortVersion="$version" \
    -c.mac.bundleVersion="$version" \
    -c.mac.identity=null
)

app="$src/dist/mac-universal/Infinitary.app"
[ -d "$app" ] || fail "the build made no Infinitary.app"
built=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$app/Contents/Info.plist")
[ "$built" = "$version" ] || fail "the build says version $built, not $version"

# The updater, off. The build marks itself a copy installed from the disk
# image (scripts/mark-mac-installation.mjs), which turns on upstream's
# self-installing updater and its daily feed read. Without the mark the app
# reads its installation as unconfirmed: it checks no feed, sends no active
# mark, offers no update and greys out Check for Updates
# (src/core/update/updateChecker.ts, `createInstalledUpdateChecker`).
receipt_attribute=$(node -p 'require(process.argv[1]).attribute' "$src/packaging/mac-installation.json")
receipt_file="$app/$(node -p 'require(process.argv[1]).path' "$src/packaging/mac-installation.json")"
xattr -d "$receipt_attribute" "$receipt_file"
if xattr -p "$receipt_attribute" "$receipt_file" >/dev/null 2>&1; then
  fail "the installation mark is still on the build, so its updater would be on"
fi
say "updater off: the installation mark is removed"

say "signing"
codesign --force --deep --timestamp=none --sign "$SIGN_IDENTITY" "$app"
codesign --verify --deep --strict "$app"
say "signature verified"

if [ "$build_only" = 1 ]; then
  keep_build=1
  say "built and signed $version: $app"
  say "nothing was installed; delete $build_root when done with it"
  exit 0
fi

# The build took minutes: check again right before anything is moved or copied.
refuse_if_running

old_version="none"
if [ -d "$INSTALL_PATH" ]; then
  old_version=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$INSTALL_PATH/Contents/Info.plist" 2>/dev/null || echo unknown)
fi

# Whether the installed app is a fork build: signed with the captain's certificate.
installed_is_fork() {
  codesign --verify -R="certificate leaf = H\"$SIGN_IDENTITY\"" "$INSTALL_PATH" 2>/dev/null
}

previous="$build_root/previous.app"
if [ -d "$INSTALL_PATH" ] && ! installed_is_fork; then
  # The first go-live, over a stock install: the fork starts from a blank
  # slate (FORK.md, "Going live"). The stock app's data folder and the app
  # itself are moved aside, never deleted, into one folder beside the data
  # folder; the app goes inside it, not beside it in /Applications, where
  # macOS could still open it for the bundle id the fork shares.
  aside="$DATA_DIR.before-fork-$(date +%Y-%m-%d)"
  [ ! -e "$aside" ] || fail "$aside already exists; nothing was moved"
  size="no saved data"
  if [ -d "$DATA_DIR" ]; then
    size=$(du -sh "$DATA_DIR" | cut -f1)
    mv "$DATA_DIR" "$aside"
  else
    mkdir "$aside"
  fi
  mv "$INSTALL_PATH" "$aside/Infinitary.app"
  cat >"$aside/SET-ASIDE-NOTE.md" <<NOTE
# The stock Infinitary's saved data and app, set aside for the fork

- **What:** the saved data folder of the stock Infinitary $old_version from the captain's trial before the fork ($size, with its own first mate database, accounts and sign-ins), moved here from $DATA_DIR, and that app, in \`Infinitary.app\`.
- **Why:** the fork starts from a blank slate, and every part of the trial is ported over deliberately, if at all.
- **Task:** infinitary-wave0 (fork/go-live.sh, first go-live, building $version from commit $commit).
- **Where else it exists:** nowhere. The app is a released version, also on upstream's releases page.
- **When it can go:** on the captain's word.
- **Going back:** quit Infinitary and stop its background copy (\`launchctl bootout gui/$(id -u)/$RUN_LABEL\`), move $DATA_DIR aside, move \`Infinitary.app\` from here into /Applications, then rename this folder back to $DATA_DIR (this note can stay).
NOTE
  say "set the stock app ($old_version) and its saved data ($size) aside in $aside"
  if ! mv "$app" "$INSTALL_PATH"; then
    mv "$aside/Infinitary.app" "$INSTALL_PATH"
    fail "could not put the new copy in $INSTALL_PATH; the stock app is back, its data stays in $aside"
  fi
else
  # A later go-live: the fork's own data stays, and a copy of it and of the
  # old app goes beside it first. The record only moves forward, so once the
  # new build opens it an older app refuses it; this copy is the way back. A
  # clone takes no room until either side changes.
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  backup="$DATA_DIR.before-go-live-$stamp"
  mkdir "$backup"
  if [ -d "$DATA_DIR" ]; then
    cp -c -R -p "$DATA_DIR" "$backup/infinitary"
  fi
  if [ -d "$INSTALL_PATH" ]; then
    cp -c -R -p "$INSTALL_PATH" "$backup/Infinitary.app"
  fi
  cat >"$backup/NOTE.md" <<NOTE
# Copy of Infinitary's saved data and app before a go-live

- **What:** a copy-on-write copy of $DATA_DIR (in \`infinitary/\`) and of $INSTALL_PATH, version $old_version (in \`Infinitary.app\`), taken $stamp.
- **Why:** fork/go-live.sh replaced the app with the fork's build of $version (commit $commit). Saved data only migrates forward, so an older app refuses it once the new build has opened it; this copy is the way back.
- **Task:** infinitary-wave0 (fork/go-live.sh in the captain's infinitary-fork repository).
- **Where else it exists:** nowhere.
- **When it can go:** once the build it went live with has run for a week with no trouble.
- **Going back:** quit Infinitary and stop its background copy (\`launchctl bootout gui/$(id -u)/$RUN_LABEL\`), move $DATA_DIR aside, then move \`infinitary/\` from here into its place and \`Infinitary.app\` from here into /Applications.
NOTE
  say "kept the saved data and the old app ($old_version) in $backup"

  # The old copy moves into the build folder, which is deleted on exit, and
  # comes back if the new one cannot be put in its place.
  if [ -d "$INSTALL_PATH" ]; then
    mv "$INSTALL_PATH" "$previous"
  fi
  if ! mv "$app" "$INSTALL_PATH"; then
    [ ! -d "$previous" ] || mv "$previous" "$INSTALL_PATH"
    fail "could not put the new copy in $INSTALL_PATH; the old one is back"
  fi
fi
codesign --verify --deep --strict "$INSTALL_PATH"
say "installed $INSTALL_PATH: $version from ${commit:0:10}, replacing $old_version"
