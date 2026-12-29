# A stuck SSH proxy on Windows

`src/core/devices/sshJob.windows.integration.test.ts` runs Windows' own ssh through a real proxy that leaves a program behind, and stops it at its time limit and as remote access is turned off.
It runs only on Windows, in the Windows check's tests job (`.github/windows-tests/stuck-ssh-proxy.yml`).
Its budget is 60 s per case, since the time limit under test is 10 s on the real clock.
