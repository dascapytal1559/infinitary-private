#!/bin/bash
# phone-key.sh - the only program the Mac mini's SSH key may run on ZM4 (FORK.md, "The phone
# lines"). It is the key's command= in ~/.ssh/authorized_keys, installed outside the checkout so
# that a branch switch there cannot change what the key may run.
#
# It runs only the runner-up calls the coordinator makes. The caller's words are matched whole
# against the lines runner-up writes, every word single-quoted, and are never given to a shell:
# runner-up is started with words written here and numbers checked to a range.
#
# The calls are the ones runner-up ecbbbbc41f17 makes, so an upgrade needs them checked again. Its
# `agent record-check` and `agent measure` run any program, and `agent run` with the host provider
# runs a job outside a virtual Mac.
set -uo pipefail
export LC_ALL=C
export PATH="$HOME/.local/share/fork-phone-line/bin:$PATH:/opt/homebrew/bin"

LOG="$HOME/Library/Logs/infinitary-fork-phone-key.log"
call=${SSH_ORIGINAL_COMMAND-}
runner_up="$HOME/.local/bin/runner-up"

refuse() {
  # %q keeps a call of several lines on one log line.
  printf '%s refused: %q\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "${call:0:2000}" >>"$LOG"
  echo "phone-key: this key runs only the phone line's runner-up calls" >&2
  exit 126
}

# Leading zeros are refused: bash would read them as octal.
within() {
  [[ $1 =~ ^[1-9][0-9]{0,5}$ ]] && [ "$1" -ge "$2" ] && [ "$1" -le "$3" ]
}

agent="'.local/bin/runner-up' 'agent'"
case $call in
  "'.local/bin/runner-up' 'version'") exec "$runner_up" version ;;
  "$agent 'check'") exec "$runner_up" agent check ;;
  "$agent 'vms'") exec "$runner_up" agent vms ;;
  "$agent 'memory'") exec "$runner_up" agent memory ;;
  "$agent 'disk'") exec "$runner_up" agent disk ;;
  "$agent 'probe'") exec "$runner_up" agent probe ;;
  "$agent 'clean' '--provider' 'tart' '--place' 'zm4-1'") exec "$runner_up" agent clean --provider tart --place zm4-1 ;;
  "$agent 'attach' '--place' 'zm4-1'") exec "$runner_up" agent attach --place zm4-1 ;;
esac

run="^'\.local/bin/runner-up' 'agent' 'run' '--provider' 'tart' '--place' 'zm4-1' '--cores' '([0-9]+)' '--memory' '([0-9]+)' '--boot-timeout' '([0-9]+)' '--image' 'infinitary-lane' '--guest-check' '([0-9]+)' '--tool-cache' '/Users/admin/tool-cache'$"
[[ $call =~ $run ]] || refuse
cores=${BASH_REMATCH[1]} memory=${BASH_REMATCH[2]} boot=${BASH_REMATCH[3]} guest_check=${BASH_REMATCH[4]}
# Up to ZM4's size in fork/phone-lines.json.
within "$cores" 1 6 && within "$memory" 1024 16384 && within "$boot" 1 3600 && within "$guest_check" 1 3600 || refuse
exec "$runner_up" agent run --provider tart --place zm4-1 --cores "$cores" --memory "$memory" \
  --boot-timeout "$boot" --image infinitary-lane --guest-check "$guest_check" --tool-cache /Users/admin/tool-cache
