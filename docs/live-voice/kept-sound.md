# Kept sound

The first mate's computer keeps the sound of each call while the person has it do so, and not otherwise.
`CallSounds` (`src/core/call/callSounds.ts`) owns the files and their rows;
`SoundWriter` (`src/core/call/callSoundFile.ts`) writes one file as its call goes.
Dictation and a card's microphone keep no sound at all.

## The switch

**Keep the sound of calls** stands under Live voice in Settings, Intelligence (`CallSoundRow`, `src/renderer/src/settings/CallSoundRow.tsx`).
It is off until someone turns it on.
The first mate turns it on or off when asked, with the action `live-voice-sound` (`src/shared/liveVoiceSoundActions.ts`), which sends the same request.
Pressed, it keeps its place beside "Working..." until the first mate's computer answers,
so it never says a call's sound is no longer kept while it still is.
A press refused, or whose answer never came, says so on the row, and the switch stays as that computer last said.
Turned on, it counts from the next call.
Turned off, it also stops keeping a call going on (`CallSounds.switchedOff`):
what that call's file holds so far stays, its line says the sound is incomplete,
and turning the switch on again starts with the call after it.
Calls that ended keep their sound.
A window whose first mate's computer has no such setting shows no switch.

## What a file holds

One WAV for each call, 16 kHz 16-bit stereo: the person on the left, the voice on the right.

- A place in the file is a time in the call, on the clock its words are dated by ([Kept words](kept-words.md)).
- The left side holds only what this computer received and sent to the voice model.
  A muted microphone sends one second of silence, then nothing (`docs/live-voice.md`, "Mute"), so muted time is silence;
  so is speech that was held back and never sent.
  A piece stands where it was heard, however late it was sent, and once, however often it was sent again.
- The right side holds the voice, brought down from 24 kHz, where it played: each reply after the one before it.
  Where the person talked over the voice, the rest of that reply is left out.
- Sound reaches the file about every second, and never holds up the call.

A call with no words kept keeps no sound either, since no line could play or delete it.

## When it cannot be written

A full disk or a failed write ends the file, never the call.
The call's line in Conversation then says its sound is incomplete, and what was written still plays.
After a quit or a crash mid-call the next start makes the file's header fit what was written, and its line says the same.

## Playing, saving and removing it

An opened call's line has **Play** (`CallSoundPlay`, `src/renderer/src/app/conversationCallSound.tsx`).
It opens the app's own file viewer, whose Save puts the file in the Downloads of the computer whose window asked.
Another computer's window reads the bytes through the first mate's computer a piece at a time (`inf:calls:sound`), as it reads a card's file.
A paired browser plays no file, so there the viewer says it cannot show it and offers Save, the browser's own download (`docs/browser-door.md`).
A call going on now has no Play.

- Sound older than 30 days (`SOUND_KEEP_MS`) goes at the next start or within the hour, and its words stay.
- Delete on the call's line removes its sound, then its words.
  When the file cannot be removed the words stay too, so the line still stands for what is left.
- Purge task data removes every call's sound.
- None of these reaches a computer the first mate left, by a move or by stepping down after a takeover.
  Its copy of the calls' sound stays in `moved-away/<move>/calls/`,
  past the 30 days,
  until someone removes that folder with Remove in Settings,
  General,
  Old copies from a move (`docs/devices.md`,
  "What a move set aside").

What is stored where is in `docs/saved-data/call-sounds.md`.
