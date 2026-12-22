# Each crew orbit's own motion, and the crew spotlight

The captain approved a Home orbits panel that gives each of the home page's crew orbits its own speed and ring size, drops tilt, and adds a spotlight.
Both settings a panel reads and changes are also lines in the first mate's action catalog.

What the first mate is now told:

- The `crew-motion` action line names the setting's parts in place of size, speed and tilt: `size` 50 to 200; a speed 0 to 100 for the first mate's ring, the project ring and the group rings; a ring size 50 to 150 for the first mate's ring and the group rings; and how far the project ring stretches, 0 to 100.
- A new `crew-spotlight` action line: which crew the crew animation keeps in full light (everyone, the working crew, or the crew waiting on the captain), that the rest drop to a quarter of their light, and that it applies on the home page and on every phone.

Each rule's one home is its catalog line.
`node scripts/served-sentences.ts --base main` lists no removed or altered served sentence: the catalog lines are not in the measured served text.

Cost: the action catalog grows by about 230 tokens, about 130 for the longer `crew-motion` line and about 100 for the `crew-spotlight` line.
