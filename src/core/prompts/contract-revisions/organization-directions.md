# The first mate keeps a direction for one organization

The `direction` line of `app_change` gains a fourth kind of scope: `org:` and the id of the organization a project belongs to, as the board's project names it, read by the first mate and the crewmates of every project in that organization.
It comes from INF-381's approved plan, "Keep a rule for one organization", so a rule about one organization's work reaches only its projects' crews.
Moving a direction into an organization needs `from`, the captain's own words or click, as widening one to everywhere does; the host refuses one without, saving nothing.
The line is the rule's one home and is read through `app_state`, so the fixed context does not grow.

The words that say which directions count as the captain's yes now name the organization beside the project and everywhere:

- `update_task`'s `override` may cite a heard direction of the task's project, its organization or everywhere. Home: that parameter (`src/core/pi/taskTools.ts`).
- A refusal of a cited direction no crew of the task reads names another project's or organization's, and a scheduled check's refusal names a direction of the task's organization among those it may still cite (`captainOverrides.ts`).
- The correction tool's `reach` and its refusals name the `org:` scope of an organization a project belongs to beside a project's id, `everywhere` and `captain` (`src/core/pi/correctionTool.ts`, `correctionCases.ts`).

## Served sentences removed or altered

From `node scripts/served-sentences.ts`, for the first mate:

1. tool update_task · override
   - Before: Captain's words (this turn's; or from: a card id, their reply or click there; crewmate-tab; standing, the recorded words, to add holds; or a heard direction of the task's project or everywhere by d: id, on any turn, ending when it is revised or retired) pass soft holds you judge, until as they mean, even unrefused; empty holds takes it back.
   - After: Captain's words (this turn's; or from: a card id, their reply or click there; crewmate-tab; standing, the recorded words, to add holds; or a heard direction of the task's project, its organization or everywhere by d: id, on any turn, ending when it is revised or retired) pass soft holds you judge, until as they mean, even unrefused; empty holds takes it back.
   - Mark: kept. It says all it did, and names the organization's directions the override already accepts.
2. tool correction_case · reach
   - Before: On offer, where the instruction applies, named on the card's question and its default Keep: a project's id, "everywhere" or "captain" (First mate only).
   - After: On offer, where the instruction applies, named on the card's question and its default Keep: a project's id, the org: scope of an organization a project belongs to, "everywhere" or "captain" (First mate only).
   - Mark: kept. It says all it did, and names the organization reach an offer already accepts.
