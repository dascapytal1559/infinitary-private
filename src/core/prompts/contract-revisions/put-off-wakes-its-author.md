# A put-off card wakes its author before it comes back

A card the captain put off with a Not until choice came back as it was stored: the Automation rule raised it at its moment and woke nobody, so a card that waited on another task's close showed facts from before that close.
The served card rule told every author "A rule raises the same card then; set no reminder", so no author could refresh it either.

Now the rule's run holds the card off the stage for its author's close-out and wakes that author once with a `put-off-back` wake naming the card and what came: a task's close by its key, a time, or an event.
The author brings the card's facts up to date with `emit_card` under the same id, or leaves it as it is, and the card shows on top at its turn's end.
A crewmate hears it through its task's lane, and the first mate hears it as an `[fm-op]` on its own card.

Its homes: the card contract's Not until sentence (`ACTIONS_UNTIL` in `src/core/prompts/cardContract.ts`), served to the first mate and to crewmates alike, and the `put-off-back` wake (`captainWakes.ts`).
The fixed context grows by about six tokens.

The altered served sentences, from `node scripts/served-sentences.ts`:

Crewmate:

1. tool emit_card · actions, and command infinitary-card-axi emit · --actions
   - Before: A rule raises the same card then; set no reminder.
   - After: A rule raises the same card then and wakes you before it shows; set no reminder.
   - Mark: kept. It still says a rule raises the same card and that the author sets no reminder, and adds that the author is woken first.

First mate:

1. tool emit_card · actions
   - Before: A rule raises the same card then; set no reminder.
   - After: A rule raises the same card then and wakes you before it shows; set no reminder.
   - Mark: kept, as for the crewmate.
