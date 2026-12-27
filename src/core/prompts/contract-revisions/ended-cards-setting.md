# Ended cards: a closed card may leave at once

The captain asked for a card their crew could have closed to leave by itself, and chose a trial setting for it, Auto-close or Manual close.
The exception for cards they ask to remove goes with it.

What the first mate is now told:

- `close_card`'s description: a closed card may leave the captain's screen at once, so answer any reply of theirs on it first.
- `close_card`'s reason: a seen card may stay up with it, not always.
- The settling rule of `reply`: the card may leave their screen, and a fact they cannot move forward without goes on a note. This is that sentence's one home; every persona carries it.

The first mate also gains the `ended-cards` settings action, which sets the choice when asked.

The fixed context shrinks: three parameters and two sentences go.

## Removed or altered sentences

From `node scripts/served-sentences.ts`:

1. prompt: "When the captain's words decide what your own decision asks, however put, answer naming answers_message with settles: what they decided, in a few words; its choices go and their message is its answer."
   Kept: every clause; it gains "the card may leave their screen" and the note for a fact they cannot move forward without.
2. tool close_card: "When the captain asked for cards to go, folded into one or simply removed, close each naming their message, with answers_message for a card reply or ask_id for a main-box message, so it leaves their screen; for a fold, first revise the card that holds the content and pass folded_into too."
   Dropped: the whole sentence, since Auto-close takes every ended card off and Manual close keeps upstream's rule.
3. tool close_card · reason: "Why you ended it, in one plain line; a seen card stays up, marked ended, with it"
   Kept: every clause, with "stays" now "may stay".
4. tool close_card · folded_into: "For a fold, with answers_message or ask_id: the open card that now holds this one's content"
   Dropped: the parameter.
5. tool close_card · answers_message: "The number of the captain's reply asking for this card to go, on a card of yours or on folded_into." "Not with ask_id." "It answers nothing"
   Dropped: the parameter.
6. tool close_card · ask_id: "The id of the captain's main-box message asking for this card to go." "Not with answers_message." "It answers nothing"
   Dropped: the parameter.
7. tool steer_crewmate: "When passing on the captain's ask that a crewmate's cards go, name that message in ask_id, so it can close them with it."
   Dropped: the whole sentence.
8. call templates of close_card and steer_crewmate, which repeat 2 and 7.
   As above.
