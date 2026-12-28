#!/bin/bash
# phone-power-check.sh - ZM4's machine check for its phone line (FORK.md, "The phone lines").
# runner-up's `agent record-check` runs it on a timer, and the coordinator gives ZM4's place no
# new job while the latest result fails or is older than the setup's checkMaxAgeSeconds. A job
# already running finishes, since fork/phone-lines.json leaves stopWhenCheckFails off.
#
#   fork/phone-power-check.sh                               passes on AC power while nobody is at ZM4
#   fork/phone-power-check.sh agent [--runner-up <program>] print the login agent that records it
#
# The login agent holds this file's path, so a new name would need it installed again.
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
  *"'AC Power'"*) ;;
  *"'Battery Power'"*) echo "on battery power"; exit 1 ;;
  "") echo "pmset named no power source"; exit 1 ;;
  *) echo "not on AC power: $source_line"; exit 1 ;;
esac

# Away is the app's own reading (src/main/presence.ts): the screen locked or asleep, another
# account's session in front, or nothing touched for this many seconds.
AWAY_AFTER_SECONDS=300

# The idle reading is the one Electron's getSystemIdleTime takes. Only a locked session carries
# CGSSessionScreenIsLocked.
presence="$(osascript -l JavaScript 2>/dev/null <<'JXA'
ObjC.import("CoreGraphics");
ObjC.bindFunction("CFMakeCollectable", ["id", ["void *"]]);
const session = ObjC.deepUnwrap($.CFMakeCollectable($.CGSessionCopyCurrentDictionary()));
const idle = $.CGEventSourceSecondsSinceLastEventType($.kCGEventSourceStateCombinedSessionState, 0xffffffff);
const locked = session.CGSSessionScreenIsLocked || !session.kCGSSessionOnConsoleKey;
`idle=${Math.floor(idle)} locked=${locked ? 1 : 0} asleep=${$.CGDisplayIsAsleep($.CGMainDisplayID()) ? 1 : 0}`;
JXA
)"
# "ZM4 in use" is what the coordinator's log is searched for to count the jobs this defers
# (FORK.md, "The phone lines").
if [[ ! $presence =~ ^idle=([0-9]+)\ locked=([01])\ asleep=([01])$ ]]; then
  echo "could not read whether ZM4 is in use"
  exit 1
fi
if [ "${BASH_REMATCH[2]}" = 0 ] && [ "${BASH_REMATCH[3]}" = 0 ] && [ "${BASH_REMATCH[1]}" -lt "$AWAY_AFTER_SECONDS" ]; then
  echo "ZM4 in use"
  exit 1
fi
echo "on AC power, nobody at ZM4"
