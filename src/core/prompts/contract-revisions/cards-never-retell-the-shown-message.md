# A card never retells the message shown under its title

The captain found a card opening with "you asked ..." directly under the You asked line, which already draws the same message.
INF-1118's plan, which the captain approved, keeps the line and changes the one sentence that made authors repeat it.

What the first mate and every crewmate are now told (`CARD_AUTHORING`):

- A card opens with one sentence naming the work, or what the crew found, and where it stands, and never retells the message and time the app draws under its title.
  A card with no such line, such as one for work the crew found, opens the same way.

The reader check (`cardReader.ts`) is now given that line, and its oriented reading judges the title, the line and the opening together.

Home: the shared part of `CARD_AUTHORING`.
Token cost: about 17 tokens of the first mate's fixed context (characters / 4).

Served sentences altered (`node scripts/served-sentences.ts`), for the crewmate and the first mate alike:

1. Before: "Every card is for a captain who forgot its work: open with the ask it serves, in their terms and when made, or the crew's finding, and where it stands; then answer in a sentence."
   After: "Every card is for a captain who forgot its work: open with one sentence naming the work in their terms, or the crew's finding, and where it stands; then answer in a sentence."
   Added after it: "The app draws their message and its time under the title when it has one: never retell it."
   Mark: moved - the ask and when it was made are drawn by the app's line; the opening still names the work and where it stands.
