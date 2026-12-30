# The first mate keeps the sound of calls when asked

This fork's call sound (FORK.md, "Call sound"): the captain asked that calls be warehoused, sound included, as their dictation is.
`app_change` gains the asked action `live-voice-sound`, whose value is `{ on }`: whether each call from the next one on is kept as one file with both voices for 30 days on the first mate's computer.
Turning it off also stops keeping a call going on, as the live voice approval screen says.
It ships off, and the action sends the request Settings' Keep the sound of calls sends.
The rule's one home is that catalog line; playing and deleting a call's sound stay the captain's, in Conversation.
No served sentence is removed; the new action name adds a few tokens to the fixed part, measured by `tests/firstmate-fixed-context.test.ts`.

The ledger entry that comes with it:

app_change gains live-voice-sound (asked): whether the sound of each call is kept for 30 days on the first mate's computer, the same change Settings' Keep the sound of calls makes.
