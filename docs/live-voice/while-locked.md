# A call while the phone is locked

On the iPhone and iPad a call that is on goes on while the phone is locked or another app is in front, until End, a lost connection or an interruption.
A call still connecting as the app leaves ends there, and the line says it ended when you left the app.
Android's call ends as the app leaves the screen.

**What keeps it running.**
The app lists `audio` in `UIBackgroundModes`, so iOS leaves it running while the call's sound is open, muted or not.
`PhoneModel.active(_:)` tells the call the app left (`PhoneCall.left()`) or came back (`PhoneCall.back()`).
While a call is on, the end of the app's background time leaves the connection and the embedded Tailscale device up (`backgroundTimeEnded()`).
A call that ends out of sight asks for background time once more, long enough to tell the home, and both stop as that time ends.
When iOS gives none, both stop at once, or as the call that is on ends.
A change of network checks the connection then too, as it does in front.

**No card in front.**
While the app is out of sight the phone tells the home that no card is in front, and `PhoneCall` refuses each move with that reason, one that would open another tab's card too.
So the voice talks and takes messages, and moves and presses no card.
The home presses a card's buttons itself, so when it cannot be told that no card is in front, the call ends.
A move asked for out of sight is refused even when its turn comes after the app is back, and one that waits for its card as the app leaves stops there, even when the call ends meanwhile.
A move that finishes as the app leaves answers with no card, since its answer names the card in front as well.
Coming back tells the home the card in front again.

**What interrupts it.**
A phone call taken, or another app that takes the sound for itself, such as a video, ends the call, and the line says it dropped.
The call asks iOS for no interruption from alerts (`setPrefersNoInterruptionsFromSystemAlerts`), so where iOS shows incoming calls as a banner, one that only rings leaves it on.
With iOS's Full Screen style for incoming calls that request does nothing.

**The Live Activity.**
A Live Activity on the Lock Screen and in the Dynamic Island says that a call with the first mate is on and for how long.
It also says whether the call is muted or held, and offers Mute and End.
It shows nothing said on the call, no card and no computer's name.
A press runs in the app's process, and iOS takes one only once the phone is unlocked.
It names the call it was drawn for (`PhoneCall.id`), so one that comes late acts on no later call.

`PhoneCallActivity` starts it as the call comes on, since iOS lets an app start one only in front.
It goes with the call, however the call ended, and one that an ended app left behind goes at the next launch.
The app marks it current for three minutes, once a minute.
So one whose app iOS ended stops counting, says the call may be over and to open Infinitary, and its small mark in the Dynamic Island turns to a question mark.
The app takes it away a minute before the eight hours after which iOS ends any Live Activity.
The call then goes on with only iOS's own microphone mark, and opening Infinitary puts a new one up.
Swiped away, it stays away for that call.
With Live Activities off for Infinitary in iOS's Settings there is none, and the call goes on the same.
`CallActivity` and `CallActivityView` are in the widget part's folder, which the app compiles too, because iOS runs a press's action from the app's own copy.

`PhoneCallTests` covers what the call tells the home out of sight and what still ends it.
The call part (`PhoneJourney+Call.swift`) puts another app in front past the end of the background time, locks the simulator, and presses the Live Activity's Mute and End there.
It also holds a message on the locked phone through a pause, and ends calls out of sight from the home and by a lost connection.
A simulator suspends no app and has no phone calls, Face ID gate or radio, so a real iPhone shows those.
