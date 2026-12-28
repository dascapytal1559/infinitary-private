# What a note's Got it recorded, and its return

A press of Got it keeps what it recorded besides its close in `gotIt` on its action observation (`docs/card-threads.md`, "Bringing back a note").
A note the captain brings back names the press it reverses in `undoes`, on the availability observation that opens it again.
No migration adds them: both are optional fields of `card_observations.payload_json`.
A press saved before `gotIt` still comes back: it reopens each message still accepted on that note.
A Landed card closed before it does not, since nothing says which story notes that press read; each of those notes comes back on its own.
A build from before these fields reads such an observation as unreadable and leaves it out of the card's evidence, because the payload schemas are strict.
The card's own row, its thread and its messages read as before, so a note brought back stays open there, and a later build reads the observations again, unchanged.
