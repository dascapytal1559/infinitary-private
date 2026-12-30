# Client failed

A `turn_failed` event may carry `clientFailed: true`: the backend's own client program stopped or could not start, so no provider failed the turn.
Antigravity's program sets it, and so does its turn ended on a model the app does not run, and a turn a Claude client carried on by itself with a message joined to it.
The home sets it itself on a prompt whose turn's end never arrived from the computer that ran it.
The home then words the failure as an error of the app, its client or a tool, and counts the same one in a row toward stopping the retry.
A side without this change never sends it, and an older reader ignores it and reads the turn as its provider's failure, as before.
