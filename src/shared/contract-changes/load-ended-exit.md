A run in the `inf:computer:load` answer's `ended` list gains the optional `exitCode`: the status its wrapper exited with once its program ended, 128 plus the signal's number for a signal.
A home without this change reads past it and keeps the run as before, without a status.
A computer without this change sends no `exitCode`, so its home keeps such a run's status as unknown, never as a pass.
