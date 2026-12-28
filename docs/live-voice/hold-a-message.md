# Hold a message

On a direct Grok Voice call at xAI, press the pause button beside Mute to think in silence.
The microphone keeps listening unless muted.
Press again to go on: the press does not send the message.
A fresh pause can finish it, or more speech continues it.
A press after a turn has already gone holds the next message instead.
The button stays pressed until released or the call ends, and a new call starts with it off.
Hanging up sends no unfinished message; Conversation keeps words the voice already reported.

The call's window, the panel and the top bar share the holder's state (`message-hold` in `callShare.ts`), and the display-only chip shows it.
Right Option on the Mac and Control+Shift+H toggle Hold, the latter also from an iPad keyboard and, with cards over other apps on, from another app.
The iPhone and iPad show Holding on the row and chip.
The home lists `fork-call-hold` and offers `canHold` in the start answer only to a caller listing the same change, when the direct xAI session has a speech detector.
Without it there is no button or `inf:call:hold` request.

`quietSession.ts` sends ordinary calls' pieces immediately, before speech detection, with the provider's own wait unchanged.
During Hold, speech goes without the quiet between words or Mute's silent tail.
The call shortens or skips the lead-in when the quiet already sent, including the detector's tail, leaves less than a capture piece to spare at the session's wait.
The first pause after release is measured locally so silence already sent cannot shorten it, even when the microphone stays muted.
`QUIET_TURN_MS` and `TAKE_MS` do not settle a held turn.
The session can still sleep after 30 seconds; a replacement after sleep, a move or a broken provider socket gets up to ten minutes of the unfinished turn in order.
A broken connection during Hold gets a bounded run of reconnect attempts with increasing waits, even across release until the voice takes the turn.
An answer already playing continues unless speech interrupts it.
Results and notes that would ask for a new reply wait for the held turn to go, or for release with nothing said.
