# A standing direction has a title, a readable body and the captain's words

The captain asked for rules that read well: a presentable form of each, apart from the record that keeps their words and history.
They picked a rule card in Knowledge, agents served the title and body only, and offers made as before.
A direction was one block of text, often quoting the captain, which made a list of rules hard to read and grew what every turn reads.

What the first mate is now served:
- The `app_change` `direction` line: `add` takes `title` (at most 80 characters), `text` and `scope`, and `words` when the captain's own words are behind it. `text` is the rule in plain imperative words, never quoting the captain, in markdown; `words` is their exact words; `revise` without `title` or `words` keeps the current ones and `words` null clears them. About 100 tokens.
- `correction_case` `offer` takes `title`, shown on the card and saved with the rule. About 50 tokens.
- A served direction shows its title before its whole body, and never its words, which `knowledge` `get` reads.
- A wake, sent once on a computer that holds directions without a title, asks it to offer those rewritten on one card, changing none without the captain's click.

Each rule's one home is the `direction` line, the `correction_case` parameter or the wake.
