# Start a held batch's run when its fix is declared last

A held batch's early run started only as its declared fix's story was confirmed.
A crewmate that confirmed the story first and declared the fix after it started nothing and heard nothing, so the batch waited until someone noticed.
Declaring the fix now starts the same run when its story is already confirmed at the commit the crewmate has committed.

The Firstmate's prompt and tools are unchanged, and it hears nothing new; the fixed context does not grow.
A crewmate hears one sentence more, only where its story was confirmed before the declaration at another commit than the one it has committed, or where that commit cannot be read: the declaration starts no run, and confirming the story again does.
Its one home is `check_change`'s answer to that declaration (`BATCH_DECLARATION_WORDS.confirmAgain`).
