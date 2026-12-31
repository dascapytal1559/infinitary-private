#!/usr/bin/env bash
# Builds Infinitary from one commit of this repository with upstream's own
# identity, turns its updater off, signs it with the captain's Apple
# Development certificate, and installs it over /Applications/Infinitary.app.
# Over a fork build it keeps a copy of the old app; over any other app, such as
# upstream's own, it refuses and says what lets it pass (FORK.md).
#
#   fork/go-live.sh                      build main, sign it, install it
#   fork/go-live.sh --ref <commit>       the same from another commit
#   fork/go-live.sh --build-only [--ref <commit>] [--repo <dir>] [--into <dir>]
#                                        build and sign only; prints the app's path,
#                                        with --into keeping the app alone, there
#   fork/go-live.sh --self-update <dir>  install <dir>/Infinitary.app, built with
#                                        --into, over the running fork build: the
#                                        app's own updater runs this (FORK.md)
#
# It builds in a fresh clone under $TMPDIR, so the checkout it runs from is
# never changed, and refuses to touch the installed app or its data while any
# copy of Infinitary runs, the windowless background copy included;
# --self-update stops them itself first.
set -euo pipefail

# The settings a check points at a scratch folder, with "-" as the signing
# identity (an ad-hoc signature, which reads no keychain).
INSTALL_PATH="${FORK_INSTALL_PATH:-/Applications/Infinitary.app}"
DATA_DIR="${FORK_DATA_DIR:-$HOME/Library/Application Support/infinitary}"
# The background copy's launchd label (src/shared/codeNames.ts, `runLabelOf`).
RUN_LABEL="${FORK_RUN_LABEL:-com.getinfinitary.infinitary.run}"
# The captain's Apple team: each of its certificates names it, a renewed one too.
SIGN_TEAM=JADLCCYMHV
# One of that team's certificates by its SHA-1; empty takes the valid one that
# ends last, so a renewed certificate is used as soon as the keychain holds it.
SIGN_IDENTITY="${FORK_SIGN_IDENTITY:-}"
# What macOS holds the app to: a permission is stored with this rule, and every
# later build that satisfies it keeps the permission. codesign's own default
# names the certificate's common name instead, which a renewal can change.
# Upstream's releases name their team for the same reason (docs/alpha.md,
# "Moving releases to another Apple team"). `certificate 1` with this field is
# Apple's issuer of development certificates.
FORK_REQUIREMENT="identifier \"com.getinfinitary.infinitary\" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.1] exists and certificate leaf[subject.OU] = \"$SIGN_TEAM\""
# How long a build that was just installed has to say it started. A healthy one
# took 135 s on a busy Mac; upstream waits as long (`UPDATE_RETURN_MS`,
# src/shared/workUpdate.ts).
START_SECONDS="${FORK_START_SECONDS:-180}"
# Where the app's updater reads which step its build is at (src/core/update/forkUpdates.ts).
BUILD_PROGRESS="${FORK_BUILD_PROGRESS:-}"
# How many different old apps an update leaves, the one it just copied
# included: how many builds back one can go. Each holds over 1 GB.
KEEP_COPIES=2

say() { printf 'go-live: %s\n' "$*"; }
# A build step begins: its name, and how many of the build's 4 steps are done.
step() {
  if [ -n "$BUILD_PROGRESS" ]; then
    printf '{"step":"%s","done":%d,"of":4}\n' "$1" "$2" >"$BUILD_PROGRESS"
  fi
}
fail() {
  printf 'go-live: %s\n' "$*" >&2
  exit 1
}

usage() {
  sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'
}

ref=main
build_only=0
into=""
repo=""
self_update=""
while [ $# -gt 0 ]; do
  case "$1" in
    --build-only) build_only=1 ;;
    --ref)
      [ $# -ge 2 ] || fail "--ref needs a commit"
      ref=$2
      shift
      ;;
    --repo)
      [ $# -ge 2 ] || fail "--repo needs a folder"
      repo=$2
      shift
      ;;
    --into)
      [ $# -ge 2 ] || fail "--into needs a folder"
      into=$2
      shift
      ;;
    --self-update)
      [ $# -ge 2 ] || fail "--self-update needs the folder of a build"
      self_update=$2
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

# Whether a process runs whose command line starts with this path.
runs_from() {
  ps -axo command= | awk -v prefix="$1" \
    'substr($0, 1, length(prefix)) == prefix { found = 1 } END { exit !found }'
}

# Whether Infinitary runs: any process from the installed bundle (the window,
# its helpers, or the background copy launchd keeps after the window quits;
# a process's command line starts with its executable's path, which a search
# never does), or any copy anywhere holding the data folder's single-instance
# lock, Chromium's `SingletonLock` link to `<host>-<pid>`.
infinitary_running() {
  if runs_from "${INSTALL_PATH}/Contents/"; then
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

# Whether the installed app is the captain's fork: signed under the app's
# identifier by the captain's team, whichever of its certificates that was.
# fork-build.json cannot tell, since anyone's build of this fork carries it.
# `--ignore-resources`: a fork build with a damaged file inside is still the
# fork, which this replaces.
installed_is_fork() {
  codesign --verify --ignore-resources -R="$FORK_REQUIREMENT" "$INSTALL_PATH" 2>/dev/null
}

# The fork opens the saved data where it finds it, and saved data only moves
# forward, so another app's is never taken over without the captain moving it.
refuse_if_not_fork() {
  if [ -d "$INSTALL_PATH" ] && ! installed_is_fork; then
    printf 'go-live: %s (version %s) is not signed by the team %s,\n' "$INSTALL_PATH" "$(app_version "$INSTALL_PATH")" "$SIGN_TEAM" >&2
    printf "go-live: so it is not this fork's build, and nothing was copied or replaced.\n" >&2
    printf 'go-live: Move that app out of %s, then run this again. The new build opens\n' "$(dirname "$INSTALL_PATH")" >&2
    printf 'go-live: the saved data it finds at %s,\n' "$DATA_DIR" >&2
    printf 'go-live: so move that folder too if the build should start blank.\n' >&2
    exit 1
  fi
}

# The SHA-1 of the certificate to sign with: of the valid Apple Development
# certificates that name SIGN_TEAM, the one that ends last. FORK_SIGN_IDENTITY
# narrows them to one.
choose_certificate() {
  local valid
  valid=$(security find-identity -v -p codesigning | awk '/"Apple Development: / { print $2 }')
  [ -z "$SIGN_IDENTITY" ] || valid=$(grep -ixF -- "$SIGN_IDENTITY" <<<"$valid")
  # shellcheck disable=SC2016,SC2086 # node's own template text; one argument per certificate
  security find-certificate -a -c "Apple Development: " -p | node -e '
    const { X509Certificate } = require("node:crypto");
    const [team, ...valid] = process.argv.slice(1);
    const held = require("node:fs").readFileSync(0, "utf8")
      .match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g) ?? [];
    const [last] = held
      .map((pem) => new X509Certificate(pem))
      .map(({ fingerprint, subject, validTo }) => ({
        sha1: fingerprint.replaceAll(":", ""), names: subject.split("\n"), ends: Date.parse(validTo),
      }))
      .filter(({ sha1, names }) => valid.includes(sha1) && names.includes(`OU=${team}`))
      .sort((a, b) => b.ends - a.ends);
    if (!last) process.exit(1);
    console.log(`${last.sha1} ${new Date(last.ends).toISOString().slice(0, 10)}`);
  ' "$SIGN_TEAM" $valid
}

# Signs the bundle at $1. The two files signed under the app's identifier, the
# background file and the bundle, are signed again with FORK_REQUIREMENT:
# `--deep` would give it to every helper too, and each would fail it. The
# bundle goes last, since its signature seals the background file.
sign_app() {
  local bundle=$1 file
  codesign --force --deep --timestamp=none --sign "$SIGN_IDENTITY" "$bundle"
  [ "$SIGN_IDENTITY" != - ] || return 0
  for file in "$bundle/Contents/MacOS/Infinitary Background" "$bundle"; do
    codesign --force --timestamp=none --sign "$SIGN_IDENTITY" \
      --requirements "=designated => $FORK_REQUIREMENT" "$file"
    codesign --verify --strict -R="$FORK_REQUIREMENT" "$file"
  done
}

app_version() {
  /usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$1/Contents/Info.plist" 2>/dev/null || echo unknown
}

# The installed app into $1, copy-on-write, with a note saying why. Saved data
# is not copied here: the whole folder takes minutes, with the app closed. Only
# the record moves forward, and the new build keeps a copy of it before it
# migrates it (src/core/update/forkUpdates.ts,
# `keepRecordBeforeForkBuild`); that copy and this app are the way back.
keep_copy() {
  local backup=$1 why=$2 old_version=$3 stamp=${1##*before-go-live-}
  # Each step returns its failure: a caller testing this function turns set -e off.
  mkdir "$backup" || return 1
  if [ -d "$INSTALL_PATH" ]; then
    cp -c -R -p "$INSTALL_PATH" "$backup/Infinitary.app" || return 1
  fi
  cat >"$backup/NOTE.md" <<NOTE
# The way back from a go-live

- **What:** a copy-on-write copy of $INSTALL_PATH, version $old_version (in \`Infinitary.app\`), taken $stamp. A build that changes how the record is saved also keeps the record as it stood, before it first opens it: in \`record/\` here after an update the app installed, else in \`before-source-run/\` inside $DATA_DIR.
- **Why:** $why Saved data only migrates forward, so an older app refuses a record the new build has migrated.
- **Task:** infinitary-wave0 (fork/go-live.sh in the captain's infinitary-fork repository).
- **Where else it exists:** nowhere.
- **When it can go:** once the build it went live with has run for a week with no trouble. An update the app installs removes it once copies of $KEEP_COPIES newer builds exist. If it holds \`record/\`, only the app goes then, and the rest once it is a week old.
- **Going back:** quit Infinitary and stop its background copy (\`launchctl bootout gui/$(id -u)/$RUN_LABEL\`) and move \`Infinitary.app\` from here into /Applications. If there is a record copy, also move the record's files it holds out of $DATA_DIR, with their \`-wal\` and \`-shm\` neighbors, and copy the kept ones in. Then, before opening the older app, run \`node scripts/unpack-conversations.ts --user-data '$DATA_DIR'\` from the repository's checkout: it writes the compressed conversations of closed tasks back, and an older app that cannot read them opens the record only once it ends with exit code 0.
NOTE
}

# The record's files, as upstream's copy names them
# (src/core/storage/sourceRunCopy.ts, `SOURCE_RUN_COPY_FILES`), and SQLite's
# shared-memory files, which belong to the database and log beside them.
RECORD_FILES="firstmate.db firstmate.db-wal firstmate.db-shm saved-data-format.json
  knowledge/knowledge.db knowledge/knowledge.db-wal knowledge/knowledge.db-shm"

# Puts the record kept in $1 back, moving what the failed build left into $2.
# Every file leaves first: a newer log beside an older database would corrupt it.
restore_record() {
  local kept=$1 aside=$2 file
  mkdir -p "$aside/knowledge"
  for file in $RECORD_FILES; do
    [ ! -e "$DATA_DIR/$file" ] || mv "$DATA_DIR/$file" "$aside/$file"
  done
  for file in $RECORD_FILES; do
    [ ! -e "$kept/$file" ] || cp -c -p "$kept/$file" "$DATA_DIR/$file"
  done
}

# Puts the app at $1 in the installed one's place; the old one moves to $2 and
# comes back if the new one cannot be put there.
swap_app() {
  local new=$1 previous=$2
  if [ -d "$INSTALL_PATH" ]; then
    mv "$INSTALL_PATH" "$previous" || return 1
  fi
  if ! mv "$new" "$INSTALL_PATH"; then
    [ ! -d "$previous" ] || mv "$previous" "$INSTALL_PATH"
    return 1
  fi
}

# Whether the window, not only the background copy (which runs from a file of
# its own, "Infinitary Background"), is open.
window_running() {
  ps -axo command= | awk -v window="${INSTALL_PATH}/Contents/MacOS/Infinitary" '
    $0 == window || (index($0, window " ") == 1 && index($0, window " Background") != 1) { found = 1 }
    END { exit !found }'
}

run_loaded() {
  launchctl print "gui/$(id -u)/$RUN_LABEL" >/dev/null 2>&1
}

# Signals every process of the installed app, or only those whose command
# line starts with the path given after the signal.
signal_app() {
  local pid prefix=${2:-${INSTALL_PATH}/Contents/}
  for pid in $(ps -axo pid=,command= | awk -v prefix="$prefix" \
    '{ pid = $1; sub(/^ *[0-9]+ /, ""); if (index($0, prefix) == 1) print pid }'); do
    kill "-$1" "$pid" 2>/dev/null || true
  done
}

# Lets go of the background copy's job, ends every process of the installed
# app, and waits for them: up to a minute, as a clean stop may take.
# The app's own executables go first, and its helpers only once they have
# ended: a quit stops each program's helper process itself and leaves the
# program to run again from its record at the next start, while a helper
# ended beside its app records the program as failed. `launchctl bootout`
# returns before the background copy has ended, so it is no wait for this.
stop_app() {
  if run_loaded; then
    launchctl bootout "gui/$(id -u)/$RUN_LABEL" 2>/dev/null || true
  fi
  local waited=0
  signal_app TERM "${INSTALL_PATH}/Contents/MacOS/"
  while runs_from "${INSTALL_PATH}/Contents/MacOS/"; do
    [ "$waited" -lt 60 ] || return 1
    sleep 1
    waited=$((waited + 1))
  done
  signal_app TERM
  while infinitary_running; do
    [ "$waited" -lt 60 ] || return 1
    sleep 1
    waited=$((waited + 1))
  done
}

# Starts what ran before: the window, which starts the background copy itself,
# or the background copy alone where the window was closed.
start_app() {
  local window_was_open=$1 plist
  if [ "$window_was_open" = 0 ]; then
    for plist in "$HOME/Library/LaunchAgents/$RUN_LABEL.plist" "$DATA_DIR/run-agent.plist"; do
      if [ -f "$plist" ] && launchctl bootstrap "gui/$(id -u)" "$plist" 2>/dev/null; then
        return 0
      fi
    done
  fi
  open -a "$INSTALL_PATH"
}

# The new build writes this once its start is done, past opening the saved data
# (`noteForkStarted` in src/core/update/forkUpdates.ts).
started() {
  local commit=$1 builds=$2 waited=0
  while [ "$waited" -lt "$START_SECONDS" ]; do
    if grep -q "\"$commit\"" "$builds/running.json" 2>/dev/null; then
      return 0
    fi
    sleep 1
    waited=$((waited + 1))
  done
  return 1
}

# How this update ended, for the app to say when it runs again.
ended() {
  printf '{"commit":"%s","outcome":"%s"}\n' "$2" "$3" >"$1/last.json"
}

# The commit the app at $1 was built from, or "unknown".
app_commit() {
  plutil -extract commit raw -o - "$1/Contents/Resources/fork-build.json" 2>/dev/null || echo unknown
}

# Removes the app from a copy whose record stays. The note takes the app's
# commit, which only the app itself names: a record is no way back without a
# build that reads it.
drop_app() {
  local copy=$1 commit
  [ -d "$copy/Infinitary.app" ] || return 0
  commit=$(app_commit "$copy/Infinitary.app")
  # shellcheck disable=SC2016 # the note's own backticks
  printf -- '- **The app is gone:** a later update removed `Infinitary.app` for its size and kept the record. It was built from commit %s: to go back, put the record back as above, then run `fork/go-live.sh --ref %s` in place of moving the app.\n' \
    "$commit" "$commit" >>"$copy/NOTE.md"
  rm -rf "$copy/Infinitary.app"
  say "removed the old app and kept the record: $copy"
}

# Once a newer build is running, the old app stays only in the newest copies,
# and a record for a week: the way back for saved data a build migrated. An app
# that failed to start is no way back, so none stays.
# An update that ends badly leaves a copy too: of the app that stayed, which the
# next update copies again, or one cut short, which has no note since that is
# written last. Neither counts, or it would push out the app before it.
prune_copies() {
  local keep=$1 cutoff copy commit i left=$KEEP_COPIES held=""
  cutoff=$(date -u -v-7d +%Y%m%dT%H%M%SZ)
  # The names end in their time, so the newest come last.
  set -- "$DATA_DIR".before-go-live-*
  for ((i = $#; i > 0; i--)); do
    copy=${!i}
    # A newer one is another run's, which may still be making it.
    [ -d "$copy" ] && [[ ! "$copy" > "$keep" ]] || continue
    rm -rf "$copy/failed.app"
    commit=$(app_commit "$copy/Infinitary.app")
    if [ "$copy" = "$keep" ] || {
      [ "$left" -gt 0 ] && [ -d "$copy/Infinitary.app" ] && [ -f "$copy/NOTE.md" ] && [[ "$held" != *"$commit"* ]]
    }; then
      left=$((left - 1))
      # Two apps that name no commit may still differ.
      [ "$commit" = unknown ] || held="$held $commit"
      continue
    fi
    # `earlier-record` is one an update set aside and was cut short before it put back.
    if [ -d "$copy/record" ] || [ -d "$copy/earlier-record" ]; then
      if [[ ! "${copy##*before-go-live-}" < "$cutoff" ]]; then
        drop_app "$copy"
        continue
      fi
    fi
    rm -rf "$copy"
    say "removed an old copy: $copy"
  done
}

# Installs a build the app's updater made, over the running fork build, and
# goes back to the old one when the new one does not start.
install_built() {
  local dir=$1 builds commit app window_was_open=0 old_version backup
  [ -d "$dir/Infinitary.app" ] || fail "there is no build in $dir"
  builds=$(cd "$dir/.." && pwd)
  commit=$(basename "$dir")
  app="$dir/Infinitary.app"
  codesign --verify --deep --strict "$app" || fail "the build's signature does not verify"
  [ -d "$INSTALL_PATH" ] || fail "there is no app at $INSTALL_PATH to update"
  old_version=$(app_version "$INSTALL_PATH")
  ! window_running || window_was_open=1

  # A copy of the app opened while this runs builds and installs nothing
  # (src/core/update/forkUpdates.ts): a rebuild of this commit would delete
  # the bundle that copy runs from.
  installing_file="$builds/installing"
  printf '%s\n' "$$" >"$installing_file"
  trap 'rm -f "$installing_file"' EXIT

  if ! stop_app; then
    ended "$builds" "$commit" not-installed
    start_app "$window_was_open"
    fail "Infinitary did not stop, so nothing was replaced"
  fi

  backup="$DATA_DIR.before-go-live-$(date -u +%Y%m%dT%H%M%SZ)"
  if ! keep_copy "$backup" "The app's updater replaced it with the fork's build of commit $commit." "$old_version"; then
    ended "$builds" "$commit" not-installed
    start_app "$window_was_open"
    fail "could not copy the app; the old one stays"
  fi
  # Someone may have opened it since it was stopped; replacing it under them
  # would leave that copy running from files that are gone.
  if infinitary_running; then
    ! window_running || window_was_open=1
    if ! stop_app; then
      ended "$builds" "$commit" not-installed
      start_app "$window_was_open"
      fail "Infinitary was opened again and did not stop, so nothing was replaced"
    fi
  fi
  if ! swap_app "$app" "$dir/previous.app"; then
    ended "$builds" "$commit" not-installed
    start_app "$window_was_open"
    fail "could not replace the app; the old one stays"
  fi
  rm -f "$builds/running.json"
  # A record copy from an earlier change steps aside, so one found after the
  # start is this build's own.
  local kept="$DATA_DIR/before-source-run" earlier="$backup/earlier-record"
  [ ! -d "$kept" ] || mv "$kept" "$earlier"
  start_app "$window_was_open" || true

  if started "$commit" "$builds"; then
    if [ -d "$kept" ]; then
      mv "$kept" "$backup/record"
    fi
    [ ! -d "$earlier" ] || mv "$earlier" "$kept"
    ended "$builds" "$commit" installed
    say "installed $commit, replacing $old_version; the copy to go back to is $backup"
    rm -rf "$dir"
    prune_copies "$backup"
    return 0
  fi

  say "$commit did not start within $START_SECONDS seconds; going back"
  # A build that did not start may not answer a request to stop either.
  if ! stop_app; then
    signal_app KILL
    stop_app || fail "the new build did not stop; the copy to go back to is $backup"
  fi
  mv "$INSTALL_PATH" "$backup/failed.app"
  cp -c -R -p "$backup/Infinitary.app" "$INSTALL_PATH"
  # No copy: the build changed nothing in how the record is saved, so the old
  # app opens it as it is.
  if [ -d "$kept" ]; then
    mv "$kept" "$backup/record"
    restore_record "$backup/record" "$backup/record-after-the-failed-start"
  fi
  [ ! -d "$earlier" ] || mv "$earlier" "$kept"
  ended "$builds" "$commit" rolled-back
  : >"$dir/failed"
  start_app "$window_was_open"
  fail "$commit did not start; the old app is back, and the failed one is in $backup"
}

if [ -n "$self_update" ]; then
  install_built "$self_update"
  exit 0
fi

# Refuse before spending a build on an install that cannot happen.
if [ "$build_only" = 0 ]; then
  refuse_if_running
  refuse_if_not_fork
fi

[ -n "$repo" ] || repo=$(dirname "$0")
# The build records this folder and the next one is handed what it recorded, so
# a link left where a moved checkout was would be followed for good.
repo=$(git -C "$repo" rev-parse --show-toplevel) || fail "no git checkout at $repo"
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
if [ "$SIGN_IDENTITY" != - ]; then
  chosen=$(choose_certificate) ||
    fail "the keychain holds no valid Apple Development certificate of team $SIGN_TEAM${SIGN_IDENTITY:+ with the SHA-1 $SIGN_IDENTITY}"
  SIGN_IDENTITY=${chosen% *}
  say "signing with the certificate $SIGN_IDENTITY, which ends ${chosen#* }"
fi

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
step copy 0
git clone --quiet --shared --no-checkout "$repo" "$src"
git -C "$src" checkout --quiet --detach "$commit"

# Exactly what upstream's lockfile pins, each package checked against the
# lockfile's integrity hash, and nothing resolved fresh. The captain's
# seven-day wait governs choosing a version, not installing a pinned one.
say "installing packages"
step install 1
# The desktop build reads none of the phone's generated files (docs/testing/phone-files.md).
INFINITARY_PHONE_FILES=skip pnpm -C "$src" install --frozen-lockfile

# The steps of package.json's `package:mac`, in its order (keep them in step),
# packaged with upstream's own identity from electron-builder.yml as the
# release workflow packages it: its version stamped, nothing published, and no
# signing by electron-builder, which would otherwise sign with upstream's
# Developer ID hook. The bundle is signed below instead.
# The bundling step goes through scripts/build.ts, as the release workflow's
# `pnpm build` does, because that script alone holds the memory limit the app
# needs: electron-vite started bare gets Node's own 4 GB and runs out.
say "building the app"
step build 2
(
  cd "$src"
  node scripts/repair-koffi-calls.ts
  node scripts/generate-messages.ts --compiled
  node scripts/build-tailscale.ts
  node scripts/build.ts
  # The app reads its own source only when this index names the version the app reports.
  INFINITARY_RELEASE_VERSION="$version" node scripts/generate-self-source.mjs
  # What changed since the installed app, which What's new shows on this build's
  # first start. A build never stops for it: without one it packages upstream's
  # placeholder, and the app says it has no notes to show.
  notes=packaging/generated/release-notes.json
  if ! node fork/change-log.ts --app "$INSTALL_PATH" --app-version "$(app_version "$INSTALL_PATH")" \
    --source "$commit" --version "$version" --out "$notes"; then
    say "no change log: this build says nothing about what changed"
    node scripts/release-notes.ts generate --dev --out "$notes"
  fi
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

# What the installed app's updater reads: the commit it runs and the checkout
# whose main it follows (src/core/update/forkUpdates.ts). Written before
# signing, so the signature covers it.
node -e 'require("node:fs").writeFileSync(process.argv[1], JSON.stringify({ commit: process.argv[2], repo: process.argv[3], installPath: process.argv[4] }) + "\n")' \
  "$app/Contents/Resources/fork-build.json" "$commit" "$repo" "$INSTALL_PATH"

say "signing"
step sign 3
sign_app "$app"
codesign --verify --deep --strict "$app"
say "signature verified"

if [ "$build_only" = 1 ] && [ -n "$into" ]; then
  mkdir -p "$into"
  mv "$app" "$into/Infinitary.app"
  say "built and signed $version: $into/Infinitary.app"
  exit 0
fi

if [ "$build_only" = 1 ]; then
  keep_build=1
  say "built and signed $version: $app"
  say "nothing was installed; delete $build_root when done with it"
  exit 0
fi

# The build took minutes: check again right before anything is moved or copied.
refuse_if_running
refuse_if_not_fork

old_version="none"
if [ -d "$INSTALL_PATH" ]; then
  old_version=$(app_version "$INSTALL_PATH")
fi

# The fork's own data stays, and a copy of the old app goes beside it first. A
# clone takes no room until either side changes.
backup="$DATA_DIR.before-go-live-$(date -u +%Y%m%dT%H%M%SZ)"
keep_copy "$backup" "fork/go-live.sh replaced the app with the fork's build of $version (commit $commit)." "$old_version"
say "kept the old app ($old_version) in $backup"
# The old copy moves into the build folder, which is deleted on exit.
swap_app "$app" "$build_root/previous.app" || fail "could not put the new copy in $INSTALL_PATH; the old one is back"
codesign --verify --deep --strict "$INSTALL_PATH"
say "installed $INSTALL_PATH: $version from ${commit:0:10}, replacing $old_version"
