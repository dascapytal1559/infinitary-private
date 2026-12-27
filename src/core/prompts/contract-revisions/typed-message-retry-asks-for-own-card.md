# The answer retry for a message typed in the main box asks for the first mate's own card

INF-1099 reproduced a false "Your first mate may have missed your message" notice.
The captain typed in the main message box, the turn ended with nothing that counted, and the app's one answer retry offered "or answer in the card's thread".
The first mate wrote a line in the thread of a crewmate's card.
For a message typed in the main box that line is a comment that ends no question (INF-8644), so the message ended in the notice.

What the first mate is now told:

- The `answer-missing` wake, for a message not typed under a card: "Show them the answer now with a card of your own: emit_card and answering true. They typed this to you, so a line on a crewmate's card or a closed card does not answer it. A reaction may stand in only when the message asks for nothing."
- A message typed under a card keeps the retry's words as they were.
- The refusal of a tool the answer retry holds back names the card's thread only for a message typed under a card.

Served sentences this alters (`node scripts/served-sentences.ts` reads the prompt and the tools, which this change leaves as they were, so the list is written here):

- In the wake: "Show them the answer now with emit_card and answering true, or answer in the card's thread; a reaction may stand in only when the message asks for nothing." becomes the three sentences above for a message not typed under a card: dropped, "or answer in the card's thread", since a line on someone else's card or on a closed card does not answer that message.
- In the refusal: "show the answer with emit_card and answering true (or answer in the card's thread) or link the task that took the work over with link_tasks." becomes "show the answer with emit_card and answering true (or, when they typed under a card, answer in that card's thread) or link the task that took the work over with link_tasks."

Homes: the `answer-missing` wake (`renderAnswerMissing` in `src/core/orchestrator/captainWakes.ts`) and the answer retry's tool refusal (`ANSWER_ONLY_REFUSAL` in `src/core/orchestrator/answerDelivery.ts`).
No prompt text or tool description changes, so the fixed context is unchanged.
