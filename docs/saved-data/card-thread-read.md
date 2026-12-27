# How far a card's thread was read

The migration `src/core/storage/migration-steps/card-thread-read.ts` adds `cards.thread_read_through`,
the id of the newest message of the card's thread the captain has read on any device (`docs/card-threads.md`, "Read on every device").
Each card saved before it takes its thread's newest message, so an old thread counts as read; a card written since starts at null, which reads as 0.
`CardThreadStore` is its only writer and only moves it forward; no published view reads it.
Dropping the column reverses it: each thread's read mark is lost and nothing else.
An older build refuses the profile on its migration history (`docs/saved-data-compatibility.md`, "Before services start").
