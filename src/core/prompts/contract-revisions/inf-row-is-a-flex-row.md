# inf-row is a side-by-side row, and prose goes in a p

A card whose lines were each a `div.inf-row` holding bold, italic, link and plain text broke into narrow columns, one word per line, on an iPhone.
The frame stylesheet draws `.inf-row` as a flex row (`display: flex; align-items: center`), so every child and every text run in it is its own flex item and shrinks to its own column on a narrow card; a desktop card shows the same columns, wider.
The served card rule listed `inf-row` among the classes prose uses, which invited that markup.
The card rule now says prose goes in a `<p>`, and that `inf-row` sets its children side by side, for chips and controls.
The stylesheet is unchanged.
Its home: the card contract's one sentence on prose styling (`src/core/prompts/cardContract.ts`), served to the first mate and to crewmates alike; the fixed context grows by about a dozen tokens.

The altered served sentences, from `node scripts/served-sentences.ts`:

Crewmate, removed or altered sentences: 1, in the prompt.

- Before: Prose uses theme tokens, --font-mono and inf-mono, inf-muted, inf-row, inf-grid and inf-panel classes; <details> takes a <summary>, <mark> holds the one thing to notice, <kbd> a key.
- After: Prose uses theme tokens, --font-mono and inf-mono, inf-muted, inf-grid and inf-panel classes, and goes in a <p>; inf-row sets its children side by side, for chips and controls; <details> takes a <summary>, <mark> holds the one thing to notice, <kbd> a key.
- Mark: kept, and it adds where prose goes and what `inf-row` is for.

First mate, removed or altered sentences: 1, the same sentence, marked the same.
