# The fork's timeline from afar

A home that is a build of the fork and answers Restart to latest sends one more optional field with its update status (`inf:home-update:*`, `src/shared/homeUpdate.ts`): `fork`, the timeline its own update notice draws (`forkUpdateSchema`, `src/shared/update.ts`).
It holds the running build, the kept build, local main and upstream, how many commits lie between them, and the newest few of each stretch.
A window that controls that home draws the same graph from it, with Restart to latest in place of Build and Restart, and never offers Update beside it.
A count pressed there asks `inf:build-changes:show`, which any paired view may already ask.
A view without this change ignores the field and shows the update as before.
A home without this change, one that is no build of the fork, or one that could not read its main sends none, and a view shows the update as before.
