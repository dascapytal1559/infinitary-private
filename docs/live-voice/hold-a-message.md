# Hold a message

On a direct Grok Voice call at xAI, press the pause button beside Mute to think in silence.
The microphone keeps listening unless muted.
Press again to go on: the press does not send the message.
A fresh pause can finish it, or more speech continues it.
A press after a turn has already gone holds the next message instead.
The button stays pressed until released or the call ends, and a new call starts with it off.
Hanging up sends no unfinished message; Conversation keeps words the voice already reported.

The call's window, the panel and the top bar share the holder's state (`message-hold` in `callShare.ts`), and the display-only chip shows it.
Right Option (right Alt on Linux) toggles Hold, and so does Control+Shift+H in the Mac's window, from an iPad keyboard and, with cards over other apps on, from another app.
Linux has no window key for it: use right Alt, the button or command search (`docs/keyboard.md`, "Keys on each system").
The iPhone and iPad show Holding on the row and chip.
The home lists `fork-call-hold` and offers `canHold` in the start answer only to a caller listing the same change, when the direct xAI session has a speech detector.
Without it there is no button or `inf:call:hold` request.

`quietSession.ts` sends ordinary calls' pieces immediately, before speech detection, with the provider's own wait unchanged.
During Hold, speech goes with up to 200 ms of lead-in, without the rest of the quiet between words or Mute's silent tail.
Grok Voice at xAI echoes a change to its wait mid-turn but still takes the turn on the opening wait.
On the first speech while holding or continuing after release, the call replays the untaken turn into a session opened with 2,500 ms of room for earlier quiet, detector tail and lead-in.
If a reply is due or playing, speech continues to the same session until the provider cuts the reply or it finishes.
The microphone can pick up the voice itself, so local speech detection alone never interrupts a reply.
The call times a fresh ordinary pause from release or the latest speech (500 ms at Standard, 1,000 ms at Longer), then supplies closing silence even on Mute.
After the voice takes the turn, the next quiet moment or new speech moves back to a session with the ordinary wait.
`QUIET_TURN_MS` and `TAKE_MS` do not settle a held turn.
The session can still sleep after 30 seconds; a replacement after sleep, a move or a broken provider socket gets up to ten minutes of the unfinished turn in order.
A broken connection during Hold gets a bounded run of reconnect attempts with increasing waits, even across release until the voice takes the turn.
An answer already playing continues unless speech interrupts it.
Results and notes that would ask for a new reply wait for the held turn to go, or for release with nothing said.
