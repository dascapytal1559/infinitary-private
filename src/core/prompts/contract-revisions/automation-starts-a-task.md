# An automation that starts a task

The captain approved rules that start a task on an event with no first mate turn, so an alert reaches a crewmate while the first mate is busy.

- **The `automation-edit` line** says what `startTask` does, what its task carries, and that null has the rule wake the first mate again.
  It is the one home of that rule; the action's current value answers `startTask` where a rule has it.
- **The `scheduled` wake** has a second form for an event whose task could not be filed: it names the reason, says nothing else tries it, and asks the first mate to find what stops it and start the work itself when it still matters.
- **A new `automation-event` wake** goes to the crewmate of a task such a rule started, when a later event arrives on its thread.
  It is never served to the first mate.
- **A started task's brief** carries the event after its goal, fenced as data from outside.
- The words add about 80 tokens where action lines are served, and none to the fixed context.
