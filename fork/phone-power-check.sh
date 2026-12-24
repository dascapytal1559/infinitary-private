#!/bin/bash
# phone-power-check.sh - ZM4's machine check for its phone line (FORK.md, "The phone lines").
# runner-up's `agent record-check` runs it on a timer, and the coordinator gives ZM4's place no
# new job while the latest result fails or is older than the setup's checkMaxAgeSeconds. A job
# already running finishes, since fork/phone-lines.json leaves stopWhenCheckFails off.
#
#   fork/phone-power-check.sh                               passes only while macOS draws from AC power
#   fork/phone-power-check.sh agent [--runner-up <program>] print the login agent that records it
#
# The first line it prints is the reason runner-up's status and log show.
set -uo pipefail

INTERVAL=15
LABEL=com.getinfinitary.fork-phone-power-check

if [ "${1:-}" = agent ]; then
  shift
  runner_up="$HOME/.local/bin/runner-up"
  while [ $# -gt 0 ]; do
    case "$1" in
      --runner-up) runner_up="${2:?--runner-up names a program}"; shift 2 ;;
      *) echo "usage: phone-power-check.sh agent [--runner-up <program>]" >&2; exit 2 ;;
    esac
  done
  script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"
  cat <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$runner_up</string>
    <string>agent</string>
    <string>record-check</string>
    <string>--timeout</string>
    <string>10s</string>
    <string>--</string>
    <string>/bin/bash</string>
    <string>$script</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>StartInterval</key>
  <integer>$INTERVAL</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$HOME/Library/Logs/infinitary-fork-phone-power-check.log</string>
  <key>StandardErrorPath</key>
  <string>$HOME/Library/Logs/infinitary-fork-phone-power-check.log</string>
</dict>
</plist>
EOF
  exit 0
fi

# pmset's first line names the source macOS draws from: 'AC Power', 'Battery Power' or 'UPS Power'.
source_line="$(pmset -g ps 2>/dev/null | head -n 1)"
case "$source_line" in
  *"'AC Power'"*) echo "on AC power" ;;
  *"'Battery Power'"*) echo "on battery power"; exit 1 ;;
  "") echo "pmset named no power source"; exit 1 ;;
  *) echo "not on AC power: $source_line"; exit 1 ;;
esac
