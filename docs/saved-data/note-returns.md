# What a note's Got it recorded, and its return

A press of Got it keeps what it recorded besides its close in `gotIt` on its action observation (`docs/card-threads.md`, "Bringing back a note").
A note the captain brings back names the press it reverses in `undoes`, on the availability observation that opens it again.
The same observation keeps in `offeredAt` when the note's words were last offered before it closed, in epoch milliseconds.
A message sent since is therefore not answered by its return (`CardStore.offeredAt`).
No migration adds them: all three are optional fields of `card_observations.payload_json`.
A press saved before `gotIt` still comes back: it reopens each message still accepted on that note.
A combined card of merged changes from an earlier build (`docs/saved-data/combined-card-of-merged-changes.md`) comes back alone, and so does each note it listed.
A build from before these fields reads such an observation as unreadable and leaves it out of the card's evidence, because the payload schemas are strict.
The card's own row, its thread and its messages read as before, so a note brought back stays open there, and a later build reads the observations again, unchanged.
