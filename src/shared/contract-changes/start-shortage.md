# Start shortage

A placed conversation's `turn_ended` event may carry `startShortage`: the system's code, such as `EAGAIN`, for refusing to start the turn's client because the computer had no room for one more program.
The home then keeps the task's retry going until there is room, and its Activity says so, as for a client on the home's own computer.
A side without this change never sends it, and the home reads the end as an app error, which stops the retry after the third time.
An older home ignores it.
