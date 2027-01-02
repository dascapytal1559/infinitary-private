# The nudge past a check-back's bound names the check-back

A crewmate's own check-back, with nothing of its running, counts as its task moving for the first 2 hours after it was set (`checkBackPastBound`, `JOB_BOUND_MS`).
Past that the first mate hears once (`check-back-bound`) and the idle ladder nudges the crewmate at once, since its idle clock is already 2 hours old.
That nudge was the plain one, "You stopped with nothing running and nothing up for the captain to decide", although the check-back still stood.
Crewmates waiting on check-backs of 7 to 14 hours read it as a lost check-back, blamed an app update or the turns that keep a conversation ready, and reported that cause; one task spent 18 such nudges.
Nothing the app does changes: the same wake, the same nudge at the same time, and the nudge's turn still clears the check-back.

What a crewmate is now told:

- Past its check-back's bound, with no captain reply waiting, no note up, no kept merge stopped and a task that is neither a step nor an answer, the nudge says: `Your check-back "<what it waits for>" is due in <time left>. With nothing of yours running, a check-back counts as your task moving for its first 2 hours only; those have passed, so the first mate has been told and may hold your task until then. If you still wait for it, report again with check_back for the time left and end your turn; otherwise either finish with your report and merge card, as your instructions say, or say what blocks you.`
- Its opening, `Your check-back `, is one of the nudge's forms, so the replay still plays a nudge its recording never saw as a silent turn (`isIdleNudge`).

Home: the `idle-nudge` wake's words, `checkBackNudgeText` in `src/core/orchestrator/idleWakes.ts`, with the check-back passed by `IdleRungs.nudge`.
The first mate's prompt and tools are unchanged, so its fixed context does not grow.
