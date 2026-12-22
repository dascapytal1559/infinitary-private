# A replied card no longer waits for other work

The captain asked to take the wait for other work out and keep Waiting on you as upstream draws it: "Yeah, I think we wanna gut this and revert to upstream to keep it very very simple."
This takes back `card-waits-for-work.md`.
An answer that carries `answers_message` no longer takes `waits_on`, and its card returns to the captain when its author's turn ends, as before that revision.
The `card-wait-over` wake, the `spawn_crewmate` result's line about cards waiting for the started task, the `work` wait in `cardPlaceWords` and the open card row's `waits_on` are gone with it.
No rule is added, so no home is named; the standing text shrinks by one sentence in the card contract and the `waits_on` parameter on `emit_card`, `reply` and their commands.

The removed served sentences, from `node scripts/served-sentences.ts`, all marked dropped, since the behaviour they describe is gone:

Crewmate, removed or altered sentences: 9.

- Prompt. Before: When your answer leaves the decision to other work, name that work with it in waits_on: the card leaves their stack, its choices still work, and it comes back once that ends.
- `emit_card` and `infinitary-card-axi emit`'s `waits_on`, each. Before: With an answers_message line: the open task keys or card ids this card waits for. It leaves the captain's stack until they end, and you then get a turn to update it.
- `reply` and `infinitary-card-axi reply`'s `waits_on`, each. Before: With answers_message: the open task keys or card ids the card waits for. It returns when they end.
- Mark: dropped, whole.

First mate, removed or altered sentences: 3, the prompt's sentence and `emit_card`'s two, marked the same.
