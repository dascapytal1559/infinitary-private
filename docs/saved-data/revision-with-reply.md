# A revision written with an answer

A revision's saved links (`revision_json` on `card_messages`) may carry `withReply`: the thread's next line is the answer its writer sent with that revision.
It is absent on every line saved before it, and such a line stays a message of its own beside its answer.
No migration adds it.
A build from before the field reads such a row's links as unreadable and draws none for that row, and a later build reads them again, unchanged.
A connected desktop that does not list `revision-with-reply` gets the links without it.
A connected iPhone or iPad gets the line's words with every changed place named,
and any other view that words no fact gets them as saved (`threadLinesFor` in `src/core/connection/cardCompatibility.ts`).
