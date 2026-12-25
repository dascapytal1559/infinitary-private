#!/bin/bash
# image.sh - the fork's build of the phone lines' virtual Mac image: upstream's
# scripts/virtual-mac/image.sh, then the removals in image-slim-guest.sh
# (FORK.md, "The phone lines").
#
#   fork/image.sh                        build, slim, publish as infinitary-lane
#                                        and delete the cached base image
#   fork/image.sh --copy <image> <copy>  slim a copy of a stopped image, leaving
#                                        the image as it was
#
# TART names tart, and BASE_IMAGE upstream's base, as scripts/virtual-mac/image.sh
# reads them.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/virtual-mac/vm.sh
source "$ROOT/scripts/virtual-mac/vm.sh"
export TART
PIN="$ROOT/scripts/phone-pin.json"
pin() { python3 -c "import json, sys; p = json.load(open(sys.argv[1])); print($1)" "$PIN"; }
PIN_XCODE="$(pin 'p["xcode"]')"
PIN_IOS_BUILDS="$(pin '" ".join(dict.fromkeys(d["iosBuild"] for d in p["devices"].values()))')"
BASE_IMAGE="${BASE_IMAGE:-ghcr.io/cirruslabs/macos-tahoe-xcode:$PIN_XCODE}"
export BASE_IMAGE

WORK="$(mktemp -d "${TMPDIR:-/tmp}/fork-image.XXXXXX")"
# Images this run made and has not published, so a failure leaves none behind.
UNFINISHED=()
RUNNING=
cleanup() {
  if [ -n "$RUNNING" ]; then stop_vm "$RUNNING"; fi
  for image in ${UNFINISHED[@]+"${UNFINISHED[@]}"}; do
    "$TART" delete "$image" > /dev/null 2>&1 || true
  done
  rm -rf "$WORK"
}
trap cleanup EXIT

# slim_copy <image> <copy>
slim_copy() {
  local image="$1" copy="$2" cpu memory
  read -r cpu memory <<< "$("$TART" get "$image" --format json |
    python3 -c 'import json, sys; d = json.load(sys.stdin); print(d["CPU"], d["Memory"])')"
  "$TART" clone "$image" "$copy"
  UNFINISHED+=("$copy")
  # Small while it only deletes files, so it fits beside a running phone job.
  "$TART" set "$copy" --cpu 2 --memory 4096
  mkdir -p "$WORK/share"
  cp "$ROOT/fork/image-slim-guest.sh" "$WORK/share/"
  RUNNING="$copy"
  start_vm "$copy" "$WORK/tart-run.log" "$SHARED/share/image-slim-guest.sh" "--dir=share:$WORK/share:ro"
  "$TART" exec "$copy" /bin/bash -lc \
    "$(printf 'PIN_XCODE=%q PIN_IOS_BUILDS=%q /bin/bash %q' "$PIN_XCODE" "$PIN_IOS_BUILDS" "$SHARED/share/image-slim-guest.sh")"
  shutdown_vm "$copy"
  RUNNING=
  # run.sh and a borrowed place clone the image at the size it carries.
  "$TART" set "$copy" --cpu "$cpu" --memory "$memory"
}

# The base shares its blocks with the image built from it, so what was removed
# stays on disk until the base goes too. A base that is a local image stays.
delete_cached_base() {
  local repository="${BASE_IMAGE%%@*}" cached name
  repository="${repository%:*}"
  cached="$("$TART" list --source oci --quiet)"
  while read -r name; do
    case "$name" in
      "$repository":* | "$repository"@*) "$TART" delete "$name" ;;
    esac
  done <<< "$cached"
}

case "${1:-}" in
  --copy)
    [ $# -eq 3 ] || { echo "usage: fork/image.sh --copy <image> <copy>" >&2; exit 2; }
    slim_copy "$2" "$3"
    UNFINISHED=()
    echo "$3 is ready."
    ;;
  "")
    # Upstream's build imports iOS 26.1 unless the version it asks for is
    # already in the guest. The pin's own iOS always is by then, so the disk
    # it insists on naming is never read.
    mkdir -p "$WORK/no-runtime"
    : > "$WORK/no-runtime/unused.dmg"
    UNFINISHED=(infinitary-lane-full)
    IOS_RUNTIME_VERSION="$(pin 'p["devices"]["iphone"]["ios"]')" IOS_RUNTIME_DMG="$WORK/no-runtime/unused.dmg" \
      /bin/bash "$ROOT/scripts/virtual-mac/image.sh" infinitary-lane-full
    slim_copy infinitary-lane-full infinitary-lane-slim
    "$TART" delete infinitary-lane > /dev/null 2>&1 || true
    "$TART" rename infinitary-lane-slim infinitary-lane
    UNFINISHED=()
    "$TART" delete infinitary-lane-full
    delete_cached_base
    echo "infinitary-lane is ready, slimmed."
    ;;
  *)
    echo "usage: fork/image.sh [--copy <image> <copy>]" >&2
    exit 2
    ;;
esac
