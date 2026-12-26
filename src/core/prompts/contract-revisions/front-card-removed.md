# A task has no front card

The captain chose the task record as an initiative's standing place and asked for the front card to go: "ok task record is fine. we'll use the task record. lets start cleaning out our front card concept."
This takes back `front-card.md`.
A crewmate's `emit_card` no longer takes `front`, and no card is marked, opened first or kept open for it: a Tasks row opens the waiting decision, then the newest card, then the task record, as upstream does, and the Crewmate tab takes messages on every task.
The first mate's `answer-closed` wake is back to upstream's: its handoff's `close` always reads `done`, and its line that the task stays open is gone.
An answer task that keeps working past the captain's choice says so with `continues` on that card, as the card contract already teaches; no rule is added and no home is named.

The removed served sentences, from `node scripts/served-sentences.ts`, marked dropped, since the behavior they describe is gone:

Crewmate, removed or altered sentences: 6.

- `emit_card` and `infinitary-card-axi emit`'s `front`, each. Before: True makes this note your task's front card: its row opens it first, the captain talks to you in its thread, and only you or the task's end close it.
- The same, each. Before: False unmarks; omitted keeps.
- The same, each. Before: It takes no actions.
- Mark: dropped, whole.

First mate, removed or altered sentences: none in the standing text.
The wake's line, which the script does not measure, is dropped with it: "The task stays open: it holds its front card, so its crewmate hears this choice and keeps working, and it closes only when its crewmate closes that card or the task ends."
