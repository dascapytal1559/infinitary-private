# How far a card's thread was read

`openDatabase` adds `cards.thread_read_through` after the migrations rather than by a migration of its own,
so no migration number is taken (`src/core/storage/cardThreadReadColumn.ts`).
It holds the id of the newest message of the card's thread the captain has read on any device (`docs/card-threads.md`, "Read on every device").
In the same transaction that adds the column, each card saved before takes its thread's newest message, so an old thread counts as read; a card written since starts at null, which reads as 0.
`CardThreadStore` is its only writer and only moves it forward; no published view reads it.
An older build of this fork opens the profile and leaves the column unread; a line that arrives under it counts as new here until its thread is read.
Undoing it, in a build without the column, needs no step.
