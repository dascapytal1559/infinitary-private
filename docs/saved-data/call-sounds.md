# Call sounds

While **Keep the sound of calls** is on (`docs/live-voice/kept-sound.md`),
each call's sound is one file,
`calls/<call id>.wav`,
in the data folder of the computer where the first mate lives (`AppPaths.callsDir`).
The folder and its files are readable by their user alone.
`CallSounds` (`src/core/call/callSounds.ts`) is their one writer.

- The fork's own table `call_sounds` in `firstmate.db` (`src/core/storage/callSoundsTable.ts`) has a row for each file:
  its call, when that call started and whether the file is whole.
  The table takes no migration number, and no published view reads it.
  A row is written before its file and marked whole only at the call's own end, so a call cut short reads as incomplete.
- The switch is the settings row `live-voice-sound`.
  A row that is missing or cannot be read is off.
- An hour of a call takes about 230 MB, and a file goes after 30 days.
- A first mate's move carries the files with the record.
  A computer the first mate left,
  by a move or by stepping down after a takeover,
  keeps its own copy in `moved-away/<move>/calls/`,
  which the 30 days,
  Delete and Purge task data never reach;
  Remove under Old copies from a move in Settings,
  General clears it (`docs/devices.md`,
  "What a move set aside").
  A copy another computer keeps holds the rows and none of the files (`MOVE_ONLY_ROOTS`, `src/core/homeMove/record.ts`), so after a takeover from it no earlier call plays.
- An older build reads neither the table nor the folder, and leaves both as they are.
  Sound kept before going back to one stays past its 30 days until a build that knows it starts again.
