# A port reopened while programs start

`src/core/connection/listenPastStarts.integration.test.ts` is in the integration cohort,
since four loops start one real `git --version` after another on the programs' thread for as long as each case runs.
One case closes the port paired devices use and listens there again, over and over, until 100 of those programs have ended;
on Linux each program is looked for in 6,000 missing folders first, which it does while it still holds the port.
Without the wait, all 40 runs in a Linux container failed and with it all 40 passed;
a Mac holds the port too briefly for the case to fail there without the wait.
