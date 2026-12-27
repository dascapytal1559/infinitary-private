# Closing a card on request

The captain wants an explicit request to remove a card to work even after the offer ends.
The visible-card hint identifies an ended card without treating it as open.
The description of `close_card` owns how to cite the request and who may dismiss the card.
The command line for a crewmate carries the same citation sentence because omitting the request keeps a seen card up.
An older unanswered reply does not override a newer explicit request; unsent input or a later reply still keeps the card up.

The fixed text grows by about 54 tokens on typed tools, 31 on the first mate's commands and 57 on a crewmate's commands.

## Removed or altered sentences

From `node scripts/served-sentences.ts`: the four tool entries for both seats and the same four entries in a crewmate's command help, in order.

1. `close_card`: "When the captain asked for cards to go, folded into one or simply removed, close each naming their message, with answers_message for a card reply or ask_id for a main-box message, so it leaves their screen; for a fold, first revise the card that holds the content and pass folded_into too."
   Moved to the description and its message fields: "When the captain explicitly asks to remove a card, close it even if ended, naming their reply with answers_message or their message with ask_id (crewmate-tab for your Crewmate tab); if the reply also settles it, settle first. For a fold, first revise the receiving card and pass folded_into too on each close. The first mate can dismiss any ended card but passes requests for a crewmate's open card to its author."
2. `reason`: "Why you ended it, in one plain line; a seen card stays up, marked ended, with it"
   Kept and extended: "Why you ended it, in one plain line; a seen card stays up, marked ended, with it unless removed by request"
3. `answers_message`: "The number of the captain's reply asking for this card to go, on a card of yours or on folded_into."
   Kept and extended: "The number of the captain's reply asking for this card to go, on this ended card, a card of yours or folded_into."
4. `ask_id`: "The id of the captain's main-box message asking for this card to go."
   Kept and extended: "The id of their main-box message asking for this card to go, or crewmate-tab for their latest line in your Crewmate tab."
5. First mate call template: kept the withdrawal rules and moved the citation and fold instructions as in item 1.
