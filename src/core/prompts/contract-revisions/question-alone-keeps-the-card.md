# A question alone leaves a crewmate's card as it is

The thread steer told a crewmate to revise its card "when their words change what the card should say".
A crewmate read a plain question under its card as such words: it answered in the thread and also wrote the answer onto the card, though `CARD_REPLY` says the thread line is the answer, which the card's body never repeats.

INF-1524 replayed a recorded question on Grok 4.7, and the captain approved its plan to use the sentence it tested.
A question alone changed the card in 6 of 10 replays with the earlier sentence and in 0 of 10 with this one.
When the reply asked for a change or showed a mistake, the card still changed in 9 of 10 replays with this one.
The replays covered one card, three replies and one model, and no decision card.

What a crewmate is now told, in the thread steer (`THREAD_STEER_PREAMBLE`, `src/core/orchestrator/captainWakes.ts`), the sentence's one home: a question alone leaves the card as it is, and the card is revised only when the captain's words ask for a change to it or show that something on it is wrong.
`CARD_REPLY`, an answer task's brief and the first mate's own wakes are unchanged.

The steer is a wake, so the fixed context of both seats stays the same size and `node scripts/served-sentences.ts` lists no sentence.
The one sentence altered in the steer:

1. thread steer to a crewmate
   - Before: "- prose only - and, when their words change what the card should say, also revise it with `emit_card` under the same id"
   - After: "- prose only. A question alone leaves the card as it is; only when their words ask for a change to the card, or show that something on it is wrong, also revise it with `emit_card` under the same id"
   - Mark: dropped, the cut words being "when their words change what the card should say"; the new sentence names the two cases that change a card.
