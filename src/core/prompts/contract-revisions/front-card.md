# A crewmate can mark a task's front card

A crewmate that owns ongoing work needs one standing place where the captain reads its state and talks to it, and a task's Tasks row opened its newest card or the decision waiting instead.
The crewmate's `emit_card` gains `front` (its one home is that parameter): true marks the note as its task's front card, false unmarks it, and a revision without it keeps the mark.
The host refuses actions on a front card and refuses `front` on another task's card, each refusal saying what passes.
The first mate's `answer-closed` wake is the one other home: when an answer task holds its front card, the captain's choice on another of its cards leaves the task open, the handoff's `close` reads `open` with reason `front-card`, and the wake says the task stays open and its crewmate keeps working.
No served sentence is removed or altered.
