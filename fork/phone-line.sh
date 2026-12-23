#!/bin/bash
# phone-line.sh - one Mac's phone line: it serves upstream's unchanged
# phone.yml jobs one at a time, each in a fresh virtual Mac cloned from
# image.sh's image (FORK.md, "Phone lines on the Mac mini and ZM4").
#
#   fork/phone-line.sh serve --line mini|zm4 --repo <owner/name>   poll and take jobs until stopped
#   fork/phone-line.sh once  --line mini|zm4 --repo <owner/name>   one poll, and the job it takes, then exit
#   fork/phone-line.sh agent --line mini|zm4 --repo <owner/name>   print the login agent that runs serve
#
# Each poll reads phone.yml's queued jobs. A waiting job on the small label
# goes first, as upstream's placement service starts phone_small first. For
# one job the line mints a one-job runner (generate-jitconfig) on that label
# alone, clones the image at the line's size, starts the runner inside with
# the runner's credential on standard input, waits for the job to end and
# deletes the clone. A runner nobody gave a job, because the other line took
# it, is removed with its clone. Every job taken or declined is logged with
# its reason, on standard output.
#
# Options and settings:
#   --token-file <file>   the repository token (default ~/.config/infinitary-fork/phone-line.token),
#                         a fine-grained token with Administration write on this one repository;
#                         refused unless the account owns it and nobody else can read it
#   --unisolated-network  with once only: run on tart's shared networking, for a test request
#                         made before softnet is setuid
#   IMAGE                 the image (default infinitary-lane, image.sh's default)
#   TART                  tart (default tart on PATH)
#   PHONE_LINE_LABEL, PHONE_LINE_SMALL_LABEL
#                         the labels MAC_QUEUES names (default fork-phone, fork-phone-small)
#   PHONE_LINE_POLL_SECONDS  seconds between reads of GitHub (default 30)
#   PHONE_LINE_API        GitHub's REST API (default https://api.github.com)
#   PHONE_LINE_STATE      the line's own folder (default ~/Library/Application Support/infinitary-fork/phone-line)
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/virtual-mac/vm.sh
source "$ROOT/scripts/virtual-mac/vm.sh"

API="${PHONE_LINE_API:-https://api.github.com}"
WORKFLOW=phone.yml
IMAGE="${IMAGE:-infinitary-lane}"
PHONE_LABEL="${PHONE_LINE_LABEL:-fork-phone}"
SMALL_LABEL="${PHONE_LINE_SMALL_LABEL:-fork-phone-small}"
POLL="${PHONE_LINE_POLL_SECONDS:-30}"
STATE="${PHONE_LINE_STATE:-$HOME/Library/Application Support/infinitary-fork/phone-line}"
AGENT_LABEL=com.getinfinitary.fork-phone-line

usage() { sed -n '6,8p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }
stamp() { date -u +%Y-%m-%dT%H:%M:%SZ; }
log() { printf '%s %s %s\n' "$(stamp)" "$LINE" "$*"; }
die() { printf 'phone-line: %s\n' "$*" >&2; exit 2; }

MODE="${1:-}"
[ -n "$MODE" ] || usage
shift
LINE=""
REPO=""
TOKEN_FILE="$HOME/.config/infinitary-fork/phone-line.token"
UNISOLATED=0
while [ $# -gt 0 ]; do
  case "$1" in
    --line) LINE="${2:-}"; shift ;;
    --repo) REPO="${2:-}"; shift ;;
    --token-file) TOKEN_FILE="${2:-}"; shift ;;
    --unisolated-network) UNISOLATED=1 ;;
    *) usage ;;
  esac
  shift
done

# The line's size and power rule. The Mac mini gives its line a third of its
# 24 GB; ZM4's is image.sh's own default and runs only while plugged in.
case "$LINE" in
  mini) CPUS=4; MEMORY_MB=8192; NEEDS_AC=0 ;;
  zm4) CPUS=6; MEMORY_MB=16384; NEEDS_AC=1 ;;
  *) usage ;;
esac
[[ "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || usage
case "$MODE" in serve | once | agent) ;; *) usage ;; esac
if [ "$UNISOLATED" = 1 ] && [ "$MODE" != once ]; then
  die "--unisolated-network runs one test request only: use it with once."
fi

xml() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' <<< "$1"; }
if [ "$MODE" = agent ]; then
  # Values go in through the environment, so no sed pattern ever holds them.
  SCRIPT_X="$(xml "$ROOT/fork/phone-line.sh")" LINE_X="$LINE" REPO_X="$REPO" \
    TOKEN_X="$(xml "$TOKEN_FILE")" LOG_X="$(xml "$HOME/Library/Logs/infinitary-fork-phone-line.log")" \
    LABEL_X="$AGENT_LABEL" perl -pe 's/@(SCRIPT|LINE|REPO|TOKEN|LOG|LABEL)@/$ENV{"$1_X"}/g' "$ROOT/fork/phone-line.plist"
  exit 0
fi

command -v jq > /dev/null || die "jq is not on the path."

# file_owner_mode <file>: "<uid> <octal mode>", from GNU or BSD stat.
file_owner_mode() {
  stat -c '%u %a' "$1" 2> /dev/null || stat -f '%u %p' "$1"
}

read_token() {
  local owner mode
  [ -f "$TOKEN_FILE" ] || die "No token file at $TOKEN_FILE."
  read -r owner mode <<< "$(file_owner_mode "$TOKEN_FILE")"
  [ "$owner" = "$(id -u)" ] || die "$TOKEN_FILE belongs to another account."
  if (( 8#$mode & 8#077 )); then
    die "Other accounts can read $TOKEN_FILE; make it readable by this account alone (chmod 600)."
  fi
  IFS= read -r TOKEN < "$TOKEN_FILE"
  TOKEN="${TOKEN//[[:space:]]/}"
  [ -n "$TOKEN" ] || die "$TOKEN_FILE is empty."
}

# api <method> <path under the repository, or a whole address> [json body]:
# prints the answer and fails on an HTTP error. The token goes to curl on its
# standard input, so it is on no command line.
api() {
  local method="$1" url="$2" body="${3:-}"
  case "$url" in http*) ;; *) url="$API/repos/$REPO$url" ;; esac
  local args=(-sS --fail-with-body -X "$method" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28")
  if [ -n "$body" ]; then args+=(-H "Content-Type: application/json" --data "$body"); fi
  printf 'header = "Authorization: Bearer %s"\n' "$TOKEN" | curl --config - "${args[@]}" "$url"
}

# softnet_isolated: tart's --net-softnet works from a login agent only when
# softnet runs as root, which the administrator step gives it. Softnet then
# refuses every destination that is not globally routable: the home network,
# the tailnet's 100.64.0.0/10 and link-local addresses, all but its own
# gateway. That gateway is the Mac itself: it answers DNS, and the guest
# reaches it on every port, so a service listening on all of the Mac's
# interfaces is open to the job. A list of private ranges passed to
# --net-softnet-block would also match that gateway, which softnet places in
# one of them, and cut DNS.
softnet_isolated() {
  local path real owner mode
  path="$(command -v softnet)" || return 1
  real="$(realpath "$path")" || return 1
  read -r owner mode <<< "$(file_owner_mode "$real")"
  [ "$owner" = 0 ] && (( 8#$mode & 8#4000 ))
}

on_ac_power() {
  pmset -g ps | head -n 1 | grep -F "'AC Power'" > /dev/null
}

# queued_jobs: one "<label><TAB><job id><TAB><run id><TAB><name>" line for
# each queued phone.yml job on one of the line's labels, small ones first.
queued_jobs() {
  local status runs run jobs out=""
  for status in queued in_progress; do
    runs="$(api GET "/actions/workflows/$WORKFLOW/runs?status=$status&per_page=100")" || return 1
    for run in $(jq -r '.workflow_runs[].id' <<< "$runs"); do
      jobs="$(api GET "/actions/runs/$run/jobs?filter=latest&per_page=100")" || return 1
      out+="$(jq -r --arg a "$PHONE_LABEL" --arg b "$SMALL_LABEL" '.jobs[]
        | select(.status == "queued")
        | ([.labels[] | select(. == $a or . == $b)][0]) as $label
        | select($label != null)
        | [$label, (.id | tostring), (.run_id | tostring), .name] | join("\t")' <<< "$jobs")"$'\n'
    done
  done
  printf '%s' "$out" | awk -F '\t' -v small="$SMALL_LABEL" 'NF { print ($1 == small ? 0 : 1) "\t" $0 }' |
    sort -s -t "$(printf '\t')" -k1,1 | cut -f 2-
}

idle_runners() { # idle_runners <label>: how many online runners on it wait for a job
  api GET "/actions/runners?per_page=100" |
    jq --arg l "$1" '[.runners[] | select(.status == "online" and (.busy | not) and any(.labels[]; .name == $l))] | length'
}

# A decline or wait is logged once for each job and reason, not at every poll.
SAID=""
say_once() { # say_once <job id> <text>
  local key="$1 $2"
  if ! grep -qxF "$key" <<< "$SAID"; then
    SAID+="$key"$'\n'
    log "$2"
  fi
}

# The runner's own release for macOS on Apple silicon, the newest one GitHub
# publishes, checked against the digest GitHub gives for it.
ensure_runner() {
  local release name url digest file
  release="$(api GET "$API/repos/actions/runner/releases/latest")" || return 1
  read -r name url digest <<< "$(jq -r '[.assets[] | select(.name | test("^actions-runner-osx-arm64-.*\\.tar\\.gz$"))][0] | "\(.name) \(.browser_download_url) \(.digest)"' <<< "$release")"
  [[ "$digest" == sha256:* ]] || { log "the runner release names no digest; taking no job"; return 1; }
  mkdir -p "$STATE/runner"
  file="$STATE/runner/$name"
  if ! [ -f "$file" ]; then
    curl -sSfL -o "$file.part" "$url" || { rm -f "$file.part"; return 1; }
    mv "$file.part" "$file"
  fi
  if [ "sha256:$(shasum -a 256 "$file" | awk '{ print $1 }')" != "$digest" ]; then
    rm -f "$file"
    log "the downloaded runner did not match its digest; taking no job"
    return 1
  fi
  find "$STATE/runner" -type f ! -name "$name" -delete
  RUNNER_TARBALL="$file"
}

# job_for_runner <runner name>: "<job id><TAB><run id><TAB><name>" of the
# phone.yml job GitHub gave that runner, among the newest runs.
job_for_runner() {
  local runs run
  runs="$(api GET "/actions/workflows/$WORKFLOW/runs?per_page=20")" || return 1
  for run in $(jq -r '.workflow_runs[].id' <<< "$runs"); do
    api GET "/actions/runs/$run/jobs?filter=latest&per_page=100" |
      jq -r --arg r "$1" '.jobs[] | select(.runner_name == $r) | [(.id | tostring), (.run_id | tostring), .name] | join("\t")' |
      grep . && return 0
  done
  return 1
}

# What one job holds while it runs, for the exit trap.
JOB_RUNNER_ID=""
JOB_CLONE=""
JOB_SHARE=""

end_job() {
  if [ -n "$JOB_RUNNER_ID" ]; then
    api DELETE "/actions/runners/$JOB_RUNNER_ID" > /dev/null 2>&1 || true
  fi
  if [ -n "$JOB_CLONE" ]; then
    stop_vm "$JOB_CLONE"
    "$TART" delete "$JOB_CLONE" > /dev/null 2>&1 || true
  fi
  if [ -n "$JOB_SHARE" ]; then rm -rf "$JOB_SHARE"; fi
  JOB_RUNNER_ID=""
  JOB_CLONE=""
  JOB_SHARE=""
}

# run_job <label>: mint one runner on the label, run it in a fresh clone
# until its job ends, then delete both.
run_job() {
  local label="$1" id name body answer jit runner_pid state queue idle=0 took="" released=0 code start found
  id="$(date +%s)"
  name="phone-$LINE-$id"
  ensure_runner || return 1
  JOB_SHARE="$(mktemp -d "$STATE/job.XXXXXX")"
  ln "$RUNNER_TARBALL" "$JOB_SHARE/runner.tar.gz" 2> /dev/null || cp "$RUNNER_TARBALL" "$JOB_SHARE/runner.tar.gz"
  body="$(jq -nc --arg n "$name" --arg l "$label" '{name: $n, runner_group_id: 1, labels: [$l], work_folder: "_work"}')"
  answer="$(api POST /actions/runners/generate-jitconfig "$body")" || { log "GitHub refused a runner on $label: $answer"; end_job; return 1; }
  JOB_RUNNER_ID="$(jq -r '.runner.id' <<< "$answer")"
  jit="$(jq -r '.encoded_jit_config' <<< "$answer")"
  answer=""

  JOB_CLONE="phone-line-$LINE-$id"
  local network=(--net-softnet)
  if [ "$UNISOLATED" = 1 ]; then
    network=()
    log "this run's virtual Mac uses tart's shared networking, as --unisolated-network asked"
  fi
  start="$(date +%s)"
  if ! "$TART" clone "$IMAGE" "$JOB_CLONE" ||
    ! "$TART" set "$JOB_CLONE" --cpu "$CPUS" --memory "$MEMORY_MB" ||
    ! start_vm "$JOB_CLONE" "$JOB_SHARE/tart-run.log" "$SHARED/in/runner.tar.gz" "--dir=in:$JOB_SHARE:ro" ${network[@]+"${network[@]}"}; then
    log "the virtual Mac $JOB_CLONE did not start; the job stays queued"
    end_job
    return 1
  fi
  # The guest's caffeinate (keep-mac-awake) holds only the guest; this holds the Mac.
  caffeinate -i -s -w "$VM_PID" > /dev/null 2>&1 &

  local guest
  # shellcheck disable=SC2016 # $HOME and $jit expand in the guest
  printf -v guest 'read -r jit && mkdir -p "$HOME/actions-runner" && cd "$HOME/actions-runner" && tar -xzf %q && RUNNER_TOOL_CACHE="$HOME/tool-cache" exec ./run.sh --jitconfig "$jit"' "$SHARED/in/runner.tar.gz"
  printf '%s\n' "$jit" | "$TART" exec -i "$JOB_CLONE" /bin/bash -c "$guest" > "$JOB_SHARE/runner.log" 2>&1 &
  runner_pid=$!
  jit=""

  while kill -0 "$runner_pid" 2> /dev/null; do
    sleep "$POLL" & wait $!
    kill -0 "$runner_pid" 2> /dev/null || break
    state="$(api GET "/actions/runners/$JOB_RUNNER_ID" 2> /dev/null | jq -r '"\(.status) \(.busy)"')" || continue
    case "$state" in
      *" true")
        idle=0
        if [ -z "$took" ] && found="$(job_for_runner "$name")"; then
          took="$found"
          log "took job $(cut -f 1 <<< "$took") \"$(cut -f 3 <<< "$took")\" of run $(cut -f 2 <<< "$took") from $label as $name in $JOB_CLONE: $CPUS processors, $MEMORY_MB MiB"
        fi
        ;;
      "online false")
        # Two reads in a row with the runner idle and nothing queued on its
        # label: the other line took the job this runner was minted for.
        # GitHub refuses to remove a runner running a job, so a job it was
        # given meanwhile keeps running.
        if [ -z "$took" ] && queue="$(queued_jobs)" && [ -z "$(awk -F '\t' -v l="$label" '$1 == l' <<< "$queue")" ]; then
          idle=$((idle + 1))
        else
          idle=0
        fi
        if [ "$idle" -ge 2 ] && api DELETE "/actions/runners/$JOB_RUNNER_ID" > /dev/null 2>&1; then
          JOB_RUNNER_ID=""
          released=1
          log "removed runner $name and $JOB_CLONE: another runner took the job it was minted for"
          stop_vm "$JOB_CLONE"
          break
        fi
        ;;
      *) idle=0 ;;
    esac
  done
  wait "$runner_pid"
  code=$?
  if [ "$released" = 0 ]; then
    if [ -z "$took" ] && found="$(job_for_runner "$name")"; then
      took="$found"
      log "took job $(cut -f 1 <<< "$took") \"$(cut -f 3 <<< "$took")\" of run $(cut -f 2 <<< "$took") from $label as $name in $JOB_CLONE: $CPUS processors, $MEMORY_MB MiB"
    fi
    if [ -n "$took" ]; then
      log "job $(cut -f 1 <<< "$took") ended $(api GET "/actions/jobs/$(cut -f 1 <<< "$took")" | jq -r '.conclusion // "unknown"') after $((($(date +%s) - start) / 60)) minutes; deleting $JOB_CLONE"
    else
      log "runner $name ended with status $code before any job reached it; its log: $JOB_SHARE/runner.log"
      tail -n 20 "$JOB_SHARE/runner.log" 2> /dev/null | sed 's/^/  /'
    fi
  fi
  end_job
}

# serve_once: one read of the queue, and the one job it takes.
LAST_ERROR=""
serve_once() {
  local jobs label line job run jname reason=""
  if ! jobs="$(queued_jobs 2>&1)"; then
    [ "$jobs" = "$LAST_ERROR" ] || log "could not read phone.yml's jobs: $jobs"
    LAST_ERROR="$jobs"
    return 1
  fi
  LAST_ERROR=""
  [ -n "$jobs" ] || return 0
  label="$(head -n 1 <<< "$jobs" | cut -f 1)"

  if [ "$UNISOLATED" = 0 ] && ! softnet_isolated; then
    reason="softnet is not set up as root, so a virtual Mac could reach the home network and tailnet"
  elif [ "$NEEDS_AC" = 1 ] && ! on_ac_power; then
    reason="on battery power"
  elif ! "$TART" list --source local --quiet 2> /dev/null | grep -xF "$IMAGE" > /dev/null; then
    reason="no image $IMAGE on this Mac (scripts/virtual-mac/image.sh builds it)"
  fi
  if [ -n "$reason" ]; then
    while IFS=$'\t' read -r line job run jname; do
      say_once "$job" "declined job $job \"$jname\" of run $run: $reason"
    done <<< "$jobs"
    return 0
  fi

  local waiting offered
  waiting="$(awk -F '\t' -v l="$label" '$1 == l' <<< "$jobs" | grep -c .)"
  offered="$(idle_runners "$label")" || return 1
  if [ "$offered" -ge "$waiting" ]; then
    while IFS=$'\t' read -r line job run jname; do
      [ "$line" = "$label" ] && say_once "$job" "left job $job \"$jname\" of run $run to a runner already waiting on $label"
    done <<< "$jobs"
    return 0
  fi
  run_job "$label"
}

# A clone or runner of this line left by a line that was stopped mid-job.
clear_leftovers() {
  local vm runners id
  for vm in $("$TART" list --source local --quiet 2> /dev/null | grep "^phone-line-$LINE-"); do
    log "deleting $vm, left by an earlier run of this line"
    "$TART" stop "$vm" --timeout 60 > /dev/null 2>&1 || true
    "$TART" delete "$vm" > /dev/null 2>&1 || true
  done
  runners="$(api GET "/actions/runners?per_page=100")" || return 0
  for id in $(jq -r --arg p "phone-$LINE-" '.runners[] | select((.name | startswith($p)) and .status == "offline") | .id' <<< "$runners"); do
    api DELETE "/actions/runners/$id" > /dev/null 2>&1 && log "removed runner $id, left by an earlier run of this line"
  done
}

read_token
mkdir -p "$STATE"
# One line on a Mac: a second copy, or once beside the agent, refuses.
if ! mkdir "$STATE/lock" 2> /dev/null; then
  holder="$(cat "$STATE/lock/pid" 2> /dev/null || true)"
  if [ -n "$holder" ] && kill -0 "$holder" 2> /dev/null; then
    die "This Mac's phone line already runs (process $holder)."
  fi
  rm -rf "$STATE/lock"
  mkdir "$STATE/lock" || die "Could not take $STATE/lock."
fi
echo "$$" > "$STATE/lock/pid"
trap 'end_job; rm -rf "$STATE/lock"' EXIT
trap 'exit 143' TERM INT HUP

clear_leftovers
if [ "$MODE" = once ]; then
  serve_once
  exit $?
fi
log "serving $WORKFLOW on $SMALL_LABEL, then $PHONE_LABEL: $CPUS processors, $MEMORY_MB MiB$([ "$NEEDS_AC" = 1 ] && echo ", only on AC power")"
while :; do
  serve_once || true
  sleep "$POLL" & wait $!
done
