# A bar chart is HTML rows

A figure drawn as SVG scales with its card, so a 12.5px label in a 750-unit drawing draws at about 6px in an iPhone's card, while the card's HTML words follow the phone's text size.
INF-1458 counted a week of crew cards: 92 of 121 labelled hand-drawn charts had typical labels under 8px at phone width, and about a third of the charts were bar charts.
The captain chose Approve and build on its plan, part bar-charts-as-rows: change the instruction, build no chart part and leave the renderer alone.

What the first mate's figures guide and a crewmate's cards guide now say (`CARD_AUTHORING`'s figures part):

- Before: Draw figures as inline <svg> with a viewBox, width="100%" at full width, in <figure> with an aria-label.
- After: Draw a bar chart as HTML rows, each with its label and value above a bar sized in percent, so its words keep their size on a phone; draw other figures as inline <svg> with a viewBox, width="100%" at full width. Every figure sits in <figure> with an aria-label.

Nothing checks the form: the 11px check reads SVG type only, and a figure of HTML rows passes it.

Home: the figures part of `CARD_AUTHORING` (`src/core/prompts/cardContract.ts`), which both guides read.
Token cost: none in the fixed context, since each guide is read on request; each guide grows by about 40 tokens (characters / 4).

`node scripts/served-sentences.ts` lists no removed or altered sentence for either seat, since it reads the prompt and the tools, and this sentence is served by a guide.
