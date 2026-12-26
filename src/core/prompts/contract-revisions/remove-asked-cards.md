# Cards the captain asks to remove close themselves

The captain asked for a card they ask to remove to leave by itself, whether asked in a card reply or in the main message box, after approving the plan for it.

What the first mate is now told:

- `close_card`'s description: the folded-cards sentence now covers any removal and names `answers_message` and `ask_id`. This is its one home.
- `close_card`'s parameters: `folded_into` is for a fold, beside either; `answers_message` is the captain's reply asking for the card to go; the new `ask_id` is their main-box message.
- `steer_crewmate`'s description gains: "When passing on the captain's ask that a crewmate's cards go, name that message in ask_id, so it can close them with it." This is its one home.

A crewmate's copy of a steer that names messages also carries their ids.

## Removed or altered sentences

From `node scripts/served-sentences.ts`:

1. tool close_card: "When the captain asked you to fold cards into one, first revise the card that holds the content, then close each folded card with folded_into and answers_message, so it leaves their screen."
   Moved: "When the captain asked for cards to go, folded into one or simply removed, close each naming their message, with answers_message for a card reply or ask_id for a main-box message, so it leaves their screen; for a fold, first revise the card that holds the content and pass folded_into too."
2. tool close_card · folded_into: "Only with answers_message: the open card that now holds this one's content"
   Moved: "For a fold, with answers_message or ask_id: the open card that now holds this one's content"
3. tool close_card · answers_message: "Only with folded_into: the number of the captain's message asking for the fold, on that card or another of yours."
   Moved: "The number of the captain's reply asking for this card to go, on a card of yours or on folded_into." and "Not with ask_id."
4. call template close_card, which repeats sentence 1.
   Moved: the same new sentence.
5. call template steer_crewmate.
   Kept: every sentence it had; it gains the new `steer_crewmate` one.
