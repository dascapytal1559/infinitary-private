# A checkout that hangs or crawls

Every checkout ends at a limit of its own, waits until GitHub takes the job's token and runs once more ([a-failed-checkout.md](a-failed-checkout.md)).
Three checkouts also end each try of their own download, so one stall does not use the whole step, and their limit is 10 minutes (`timeout-minutes`) to fit the tries:

- `ci.yml`, the branch check.
  Its checkout downloads twice, the history and then the pushed commit's files, and tries each download up to three times ("The branch check's tries").
- `source-journeys.yml`, the journeys' checkout of the whole history ("The whole-history tries").
- `phone.yml`, the request's checkout, as the journeys'.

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
All six tries and their pauses take 8.5 minutes at most, which leaves the step's own limit, and the second checkout, as the last resort.
`tests/fork-checkout-stall.test.ts` runs the step against a server that stalls.

## The whole-history tries

The phone request and the journeys fetch every file of the history, so a healthy checkout takes far longer than the branch check's:
on the latest day counted half took 92 seconds or less on Linux, and the slowest healthy one of all took 150.
Counted over six days of runs:

| Checkout | Checkouts | Stalled | What a stall cost |
| --- | --- | --- | --- |
| Linux journeys (`source-journeys.yml`) | 1737 | 6 | 5 to 21 minutes, then recovered |
| Phone request (`phone.yml`) | 236 | 1 | 10 minutes, and failed the request |
| Journeys chooser and Mac journeys (`journeys.yml`) | 243 | 0 | |
| Edited-tests request (`ci.yml`) | 2 | 0 | |

So each try of the two that stalled ends after 240 seconds.
A stalled try, its 10 second pause and a whole second try fit in the step's 10 minutes; the third try is for a fetch that is refused or dropped early.
A try that ends this way or fails logs "Try 1 of 3 to download from GitHub failed or ran out of time.", which is what to count.
The two that never stalled have no limit on each try.
