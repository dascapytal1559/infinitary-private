# A clone that follows origin

A computer that runs work sets its clone's default branch once, when it clones the project (`cloneProject`, `src/core/workspace/clone.ts`).
Each task start that fetched `origin`'s default branch then moves the clone's own default branch up to that commit (`followOrigin`, `src/core/helper/workingCopies.ts`),
as seeding moves the branch of a project the home keeps on itself (`docs/helper.md`, "Its working copies", "Seeding").

- It moves only as a fast-forward, so a commit merged in the clone first stays.
- It never moves while a working copy there has that branch checked out, whose files moving it would change under the crewmate.
- A start whose fetch failed, or that started from another ref, such as a working branch or the local branch ahead of `origin`'s, leaves it where it was.
- A move that fails leaves the branch where it was and never fails the start.
