# A review's pass is handed on beside the ask its report makes

A reviewer that passes a change and asks the first mate for something else in the same report no longer holds the pass until that ask is settled: the builder goes on with its delivery at once, and the first mate gets the ask as an ordinary report wake, with no line about a held pass (`Reviews.settleVerdict`).
A findings or blocked verdict beside an ask goes on as `review-verdict-beside-an-ask.md` says.
A turn's filings are listed on the first of its wakes only.

What the first mate is now told (`CrewFacts.reviewState`):

- While a review stays open past a findings or blocked verdict of its own, the builder's row adds that verdict and the version it read: `review open (<key>) at <sha>, a change of +N −M lines; last returned findings at <sha>`.
- A review that has returned no verdict yet reads as before.

Home: the crew status, and the context block that carries the same line.
No sentence the first mate was served before is removed or altered, and the fixed context does not grow.
