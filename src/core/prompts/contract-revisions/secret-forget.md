# The first mate offers to forget a saved secret

From the captain's ask that the first mate and crew can act on their word to remove a saved secret, which no line could do.
The new `secret-forget` line puts up one card naming one saved secret by its reference, and only the captain's press on it removes the secret; its current value lists each removable secret's reference, name and place, never a value.
It says not to ask the captain to forget the secret in Settings instead, so forgetting one is no longer a step for their hands.
A crewmate gets no new command: it reports the captain's words, and the first mate raises the card.
The `setting-change` wake tells the first mate once how the press went, as for the other settings a card's press changes.
The line is read through `app_state`, so the fixed context does not grow.
It is not in the prompt or a tool's description: `node scripts/served-sentences.ts` lists no served sentence removed or altered.
