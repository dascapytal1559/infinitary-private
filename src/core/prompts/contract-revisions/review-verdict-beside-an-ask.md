# An open review's crew line names the verdict it last returned

A reviewer returned findings and asked the first mate for something else in the same report.
The host sent the first mate the ask alone and sent the builder nothing, and the builder's crew line went on reading `review open (<key>) at <sha>`, so the first mate took the review for unanswered and blamed the reviewer while the builder sat idle.

The verdict now goes on at once beside the ask (`Reviews.settleVerdict`): a pass or its fixes to the builder, an ask-user finding to the reviewer, and a blocked verdict or a no-op finding that blocks to the first mate as its usual verdict wake.
A turn's filings are listed on the first of its wakes only.

What the first mate is now told (`CrewFacts.reviewState`):

- While a review stays open past a findings or blocked verdict of its own, the builder's row adds that verdict and the version it read: `review open (<key>) at <sha>, a change of +N −M lines; last returned findings at <sha>`.
- A review that has returned no verdict yet reads as before.

Home: the crew status, and the context block that carries the same line.
No sentence the first mate was served before is removed or altered, and the fixed context does not grow.
