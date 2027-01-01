# A card opens with its summary in a bordered box

The captain asked for a new card layout with a bordered executive summary at the very top.
INF-1656's plan, which the captain approved, keeps what a card opens with and puts it in the panel box cards already have, so iPhone and iPad draw it with no new build.
The captain chose two sentences, what this is and then the answer, with the question or next step staying lower down.

What the first mate and every crewmate are now told (`CARD_AUTHORING`):

- A card opens with its summary in one `<p class="inf-panel">`: the sentence that orients, then the answer in a sentence.
  The rule names the paragraph because a `<div>` around paragraphs draws uneven padding.
- A card that is only those sentences needs no box.

Merge cards built from a saved change story and the app's own cards are unchanged, and nothing checks for the box.

Home: the shared part of `CARD_AUTHORING`.
Token cost: about 26 tokens of the first mate's fixed context (characters / 4).

Served sentences altered (`node scripts/served-sentences.ts`), for the crewmate and the first mate alike:

1. Before: "Every card is for a captain who forgot its work: open with one sentence naming the project and the work in their terms, or the crew's finding, what the thing it touches does for people, how it works today and where the work stands; then answer in a sentence."
   After: "Every card is for a captain who forgot its work: open with its summary in one <p class="inf-panel">: one sentence naming the project and the work in their terms, or the crew's finding, what the thing it touches does for people, how it works today and where the work stands; then the answer in a sentence."
   Added after it: "A card that is only those sentences needs no box."
   Mark: kept - both sentences say what they said, and now sit in one box.
