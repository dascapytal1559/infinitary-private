# A replied card waits for the work its answer names

The captain asked that a card they replied to with a concern stop counting as theirs to decide while other work settles it: "it's no longer under my decision. It's now kind of waiting for the workers, waiting for other cards to be ready."
They chose that the author's answer says so, with no click of theirs.
An answer that carries `answers_message` may now carry `waits_on`, open task keys or card ids.
The host takes the card off the stack with its choices still working, shows what it waits for on its task's row and in its thread, and gives the author one turn when that ends before the card returns.
It refuses the mark, writing nothing and saying what passes, for a closed or unknown task, a circle of waits, the app's own card, a merge card, and a line that answers no open captain message.

What each model is now told, and each rule's one home:

- The card contract's CARD REPLIES (core, both models): when an answer leaves the decision to other work, name that work with it in waits_on; the card leaves the stack with its choices working and comes back once that ends.
- emit_card's `waits_on` (the first mate) and reply's `waits_on` (the crewmate's tool and its command): which line takes it, what it names, and the turn that follows.
- `spawn_crewmate`'s result after `from_card` wrote its line (the first mate): say with `waits_on` which open cards now wait for the started task. Said only then, and not on a card that never waits.
- The `card-wait-over` wake (both authors): what ended, that the card returns when this turn ends, and to revise, withdraw or leave it.
- `cardPlaceWords`' `work` wait and the open card row's `waits_on` (the first mate's reads): what an open card off the stack waits for.

No served sentence was removed or altered.
The standing text grows by one sentence in the card contract and one parameter description; the rest is served only when its event happens.
