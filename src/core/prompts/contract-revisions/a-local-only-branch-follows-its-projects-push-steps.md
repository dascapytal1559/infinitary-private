# A local-only branch follows its project's own push steps

A crewmate whose work merges on a local branch was told, in its brief, that the work "never leaves the machine", and after a passed review that it "needs no push or pull request".
Neither is what the app does when a project's own instructions push each task's branch for its checks: the app still merges locally and opens no pull request, but the branch leaves the computer.
A builder that read the brief's line beside its limit on "anything others can see" asked the captain before the push its project's steps make, while builders served the same words pushed without asking (`FORK.md`, "A local-only branch follows its project's push steps").
The limit is a protected sentence and stays word for word; the lines that contradicted the project's steps change.

What a crewmate is now told:

- The builder's brief, its local-only delivery line (`deliveryText`, also in a reviewer's brief): "local-only - work merges on a local branch, with no pull request; its branch leaves the machine only where the project's own instructions push it, such as for its checks, and that push needs no card".
  Before: "local-only - work merges on a local branch and never leaves the machine".
  Mark: kept, that local-only work merges on a local branch and that nothing else pushes it; dropped, "never leaves the machine", which a project's own push steps make untrue; added, that such a push needs no card.
- A wake, the review's `ship` handoff: "A local-only change needs no pull request."
  Before: "A local-only change needs no push or pull request."
  Mark: dropped, "push", which the brief's delivery line now decides.
- The careful-change skill, served to a builder at Careful: "follow your brief's delivery, with no pull request for local-only work."
  Before: "follow your brief's delivery, without a push or pull request for local-only work."
  Mark: dropped, "a push", which the brief's delivery line now decides.

The first mate's own words are unchanged.
The brief and the wake are served per task and are not counted by `node scripts/served-sentences.ts`, so their altered sentences are marked here.

Cost: the brief's delivery line grows by 23 words, about 30 tokens, in local-only tasks alone; the wake and the skill each lose two words.
