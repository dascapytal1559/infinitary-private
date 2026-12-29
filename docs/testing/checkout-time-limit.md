# A checkout that hangs or crawls

A git fetch that hangs or crawls never fails on its own, so its next try never starts and the job runs until GitHub's 6-hour limit.
One checkout of the Linux journeys took 53 minutes and ended without an error, while the other 16 in its run took 128 seconds at most.
So each checkout below that fetches `main`'s whole history ends after 10 minutes (`timeout-minutes` on the step):

- `source-journeys.yml`, both checkouts.
  Each try of a download ends after 75 seconds ("The whole-history tries").
  A checkout that reaches its limit counts as failed, so the wait and the second checkout run as they do after a refusal (`docs/testing.md`, "GitHub refusing a job's token").
- `ci.yml`, the branch check.
  Its checkout downloads twice, the history and then the pushed commit's files, and tries each download up to three times inside the 10 minutes ("The branch check's tries").
- `phone.yml`, the request's checkout.
  Each try of a download ends after 75 seconds too, and a checkout that still reaches its limit fails the job, which can then run again.
- `journeys.yml`.
  It checks out once, so the limit fails the job, which can then run again.

`android.yml`'s checkout needs none, since its whole job ends after 10 minutes.

## The branch check's tries

Git gives up on a download that averages under 1000 bytes a second for 60 seconds (`GIT_HTTP_LOW_SPEED_TIME`),
but it does not count while a connection is still opening:
against a server that takes the connection and never finishes the secure handshake,
git waits on in silence.
In 521 branch check checkouts,
half took 14 seconds or less and 99% took 32 or less,
but five stalled without an error:
four for 2 to 5 minutes in the fetch,
and one in the file download until the step's 10 minutes ended the job.

So each try of either download ends after 75 seconds, and the next starts after 10 seconds, then 20.
All six tries and their pauses take 8.5 minutes at most, which leaves the step's own limit as the last resort.
`tests/fork-checkout-stall.test.ts` runs the step against a server that stalls.

## The whole-history tries

The phone request and the Linux journeys fetch `main`'s history without file contents (`--filter=blob:none`), as the branch check does,
so a healthy download takes well under the limit and the time stays flat as `main` grows.
Each then downloads the checked out version's files,
and the older ones where that version left its base, which its choosers compare with.
With every file of the history in the fetch, half the Linux journeys' checkouts took 92 seconds or less on the latest day counted, up from 57 five days before,
and the slowest healthy one of all took 150.

The journeys' step drops its token, so their later steps read only files the checkout holds (`docs/testing/older-files.md`).
The phone chooser also reads versions the checkout did not compare, such as the last pass's,
and downloads them as it reads them, with the token its own step holds.

Counted over six days of runs with every file in the fetch:

| Checkout | Checkouts | Stalled | What a stall cost |
| --- | --- | --- | --- |
| Linux journeys (`source-journeys.yml`) | 1737 | 6 | 5 to 21 minutes, then recovered |
| Phone request (`phone.yml`) | 236 | 1 | 10 minutes, and failed the request |
| Journeys chooser and Mac journeys (`journeys.yml`) | 243 | 0 | |
| Edited-tests request (`ci.yml`) | 2 | 0 | |

So in the two that stalled each try of the history fetch and of the two downloads after it ends after 75 seconds, the branch check's limit,
and each of those is tried up to three times, after 10 seconds, then 20.
A stalled try and a whole one after it fit in the step's 10 minutes with room to spare; the step's own limit is the last resort.
A try that ends this way or fails logs "Try 1 of 3 to download from GitHub failed or ran out of time.", which is what to count.
The two that never stalled have no limit on each try.
