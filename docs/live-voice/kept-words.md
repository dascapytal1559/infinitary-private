# Kept words

The first mate's computer keeps every settled word of each call, the person's and the voice's, with no switch (`CallWords`, `src/core/call/callWords.ts`).
`Calls` hands it each event the call's turns take, so a call from any window or phone is kept alike.

- Each piece is one stretch of one side: who said it, its words, its time in the call and its turn's key, the key `captain_asks.call_turn` holds.
- A piece of the person's is written once its words settle, and one of the voice's as its words arrive, so a quit mid-call loses only what is being said.
  At the call's end words still being written out are kept as last shown.
- A provider that names no item for the person's words (GPT-Live, Gemini) has them grow as one stretch, so what the person says anew after a reply began is kept as its own piece after that reply.
- A reply the person talked over is marked cut; its words are all the provider sent, which can run past what was heard.
- The words live in the fork's own table `call_words` in `firstmate.db` (`src/core/storage/callWordsTable.ts`), which no published view reads.
  They go to no log, call trace, diagnostics or feedback report.
- A piece's time is when it began: the person's where the voice model heard them start speaking, and the voice's where its words began to arrive.
  A call's sound file, where one is kept, plays each piece at that time ([Kept sound](kept-sound.md)).

Conversation draws one folded line for each call that left words, a call of small talk included, where the call ended.
Opened, it lists both sides in order with their times (`CallLine`, `src/renderer/src/app/conversationCalls.tsx`).
Its Delete asks once and removes that call's sound, then its words, zeroing them in the file and emptying the write-ahead log; a call deleted while it goes keeps no more.
Purge task data removes every call's sound and words the same way.
A phone neither reads nor deletes them.

The list reads only the stretch Conversation has read, through an index, since it is asked for often and the words only grow.
