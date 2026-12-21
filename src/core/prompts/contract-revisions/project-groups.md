# The first mate makes project groups by hand

The `project-group` line of `app_change` replaces `organization-name`.
It makes, changes or removes a named collection of projects: projects added by hand, organizations, each a shortcut for all its projects and later ones, and other groups.
It comes from INF-483's approved plan, whose answers were "Several groups, and groups inside groups" and "Every group shows on Home".
The line is the change's one home and is read through `app_state`, so the fixed context does not grow.

What the first mate is now told:

- A change to a group that directions rest on, its own or a group's around it, needs `from`, where the captain's own words or click for it were heard; the host refuses one without, naming the directions. Home: the `project-group` line and its refusal (`src/core/workspace/projectGroups.ts`).
- The answer names each project that starts or stops reading a direction, which it tells the captain. Home: the `project-group` line.
- The `direction` line's scope takes a project group's, as `project-group`'s current groups name it, in place of an organization's `org:` scope, and says a heard direction is no yes in a project whose place in the group the captain has not confirmed. Home: the `direction` line (`src/shared/actions.ts`).
- `update_task`'s `override`, the refusals of a cited direction, and the correction tool's `reach` with its refusals and wakes name a project group where they named an organization (`src/core/pi/taskTools.ts`, `src/core/orchestrator/captainOverrides.ts`, `src/core/pi/correctionTool.ts`, `src/core/decisions/correctionCases.ts`, `src/core/orchestrator/noticeWakes.ts`).
- An override citing a direction also ends when the direction stops counting for the task's project. Home: the `override` description, the answer to a recorded one, and the crewmate's two notices (`directionOverrideWords` and `directionOverrideEndedWords` in `src/shared/holds.ts`).

## Served sentences removed or altered

From `node scripts/served-sentences.ts`, for the first mate:

1. tool update_task · override
   - Before: Captain's words (this turn's; or from: a card id, their reply or click there; crewmate-tab; standing, the recorded words, to add holds; or a heard direction of the task's project, its organization or everywhere by d: id, on any turn, ending when it is revised or retired) pass soft holds you judge, until as they mean, even unrefused; empty holds takes it back.
   - After: Captain's words (this turn's; or from: a card id, their reply or click there; crewmate-tab; standing, the recorded words, to add holds; or a heard direction of the task's project, a group it is in or everywhere by d: id, on any turn, ending when it is revised or retired, or stops counting for that project) pass soft holds you judge, until as they mean, even unrefused; empty holds takes it back.
   - Mark: kept. A group carried over from an organization is one of the groups it now names, and a project that leaves a group ends an override that rested on the group's direction.
2. tool correction_case · reach
   - Before: On offer, where the instruction applies, named on the card's question and its default Keep: a project's id, the org: scope of an organization a project belongs to, "everywhere" or "captain" (First mate only).
   - After: On offer, where the instruction applies, named on the card's question and its default Keep: a project's id, a project group's scope, "everywhere" or "captain" (First mate only).
   - Mark: kept. An `org:` scope is still the scope of the group carried over from that organization.

`served-sentences.ts` does not list the two correction wakes or the `app_change` lines, since neither is in its instruction sets.
