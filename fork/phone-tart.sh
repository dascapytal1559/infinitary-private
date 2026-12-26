#!/bin/sh
# The phone line's tart on ZM4. A running virtual Mac keeps ZM4 from idle sleep, so a job
# finishes after ZM4 is unplugged, and it never plays through ZM4's speakers.
if [ "${1:-}" = run ]; then
  shift
  # Watches this process, which exec turns into tart, so the assertion ends with the VM.
  /usr/bin/caffeinate -i -w $$ </dev/null >/dev/null 2>&1 &
  exec /opt/homebrew/bin/tart run --no-audio "$@"
fi
exec /opt/homebrew/bin/tart "$@"
