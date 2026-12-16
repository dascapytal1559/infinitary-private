A required action's `terminal` can carry `administrator: true`: the whole command runs as root and is written without sudo, at most 8,000 characters, on Mac and Linux computers only.
A step's card for such a step can carry the run-step-password host action, whose argument names the task, the step's generation, a one-time pass and the computers that can take a typed password.
A Mac window or an Android phone that lists this change sends that pass and the typed password in the new inf:cards:step-password request, never as a card choice, and gets back whether the run started.
A view or phone that does not list it, an iPhone and a window on another system get no run-step-password action, and Run in Terminal stays as it was.
A view that does not list it reads the step's command with sudo in front of it, in the step's card and its task record, with no `administrator` field.
The home sends the inf:computer:administrator-step secret order, which runs the step there under sudo with the password on sudo's input, only to a Mac or Linux computer that lists this change.
Run in Terminal on any computer is sent the command with sudo in front of it, so a computer that does not list this change opens it as before and never gets the new order.
A captain action's `ran` can carry `password: true`, a run started by the typed password, which an older side drops.
A computer's yes ask can carry `administrator: true`, which an older reader drops.
