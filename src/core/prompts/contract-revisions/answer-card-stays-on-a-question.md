# An answer's card is no longer revised on each question

The Common workflows guide's explainer line asked every answer step for "one drawn card with citations whose first sentence answers my question as asked, revised on my questions", and the first mate relays that line to the step's crewmate as a constraint.
`CARD_REPLY` and the thread steer say otherwise: the thread line is the answer, the card's body never repeats it, and the card is revised only when the captain's words change what it should say.
A crewmate that held both, beside the captain's rule to change a card only to correct it or when the captain's words ask for it, answered a question typed under its answer card in the thread and also wrote that answer onto the card.

What the first mate is now told, in the guide's explainer section (`resources/runbooks/sequences/guide.md`, with its packaged twin in `src/core/personal/sequencesSkill.ts`): one drawn card with citations whose first sentence answers the question as asked.
The words "revised on my questions" are gone and nothing replaces them.
How a reply under a card is answered keeps its one home, `CARD_REPLY` and the thread steer, which are unchanged; so is an answer task's brief.
The explainer section shrinks by about five tokens.

`node scripts/served-sentences.ts` lists no sentence: the fixed context holds one index line for each guide, and the first mate opens a guide's body when its moment comes.
The one sentence altered in that body:

1. guide Common workflows · explainer
   - Before: One drawn card with citations whose first sentence answers my question as asked, revised on my questions.
   - After: One drawn card with citations whose first sentence answers my question as asked.
   - Mark: dropped, the cut words being "revised on my questions"; `CARD_REPLY` keeps the rule for a reply, "The thread line is the answer, which the card's body never repeats".
