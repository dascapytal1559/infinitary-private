# A steer says roughly what the captain said

The captain, in a card's thread: "In this thread I am unable to see when my messages were relayed to the crew from first mate."
They then asked for a paraphrase of the message rather than its exact words.
The app now writes a line in the thread of each open card the task's crewmate answers, and beside the task's record, when a steer that names the captain's messages is recorded.

What the first mate is now told: `steer_crewmate` takes an optional `gist`, "With ask_id, roughly what the captain said in a few words: their own words in quotes when short and plain, else a short paraphrase."

The host needs no sentence for the rest: a steer without a gist is sent as before and its line says only that the message was passed on, no gist is refused or trimmed, and a refused steer writes no line.

Home: the field's description in `steer_crewmate` (`src/core/pi/crewTools.ts`).
On commands the call template shows `[--gist "<gist>"]` and the description is in the verb's help.

The fixed context grows by about 45 tokens on tools, the field and its description, and by about 6 on commands.
