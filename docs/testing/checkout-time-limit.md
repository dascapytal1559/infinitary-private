# A checkout that hangs or crawls

A git fetch that hangs or crawls never fails on its own, so its next try never starts and the job runs until GitHub's 6-hour limit.
One checkout of the Linux journeys took 53 minutes and ended without an error, while the other 16 in its run took 128 seconds at most.
So each checkout below that fetches `main`'s whole history ends after 10 minutes (`timeout-minutes` on the step):

- `source-journeys.yml`, both checkouts.
  A checkout that reaches its limit counts as failed, so the wait and the second checkout run as they do after a refusal (`docs/testing.md`, "GitHub refusing a job's token").
- `journeys.yml`, `ci.yml` and `phone.yml`.
  They check out once, so the limit fails the job, which can then run again.

`android.yml`'s checkout needs none, since its whole job ends after 10 minutes.
