# A cap on the tasks an automation keeps open

The captain chose, on a design review of the fork's rules that start a task, to replace an urgent task's skip of the check for spare room with a cap on how many of a rule's tasks are open at once.

- **The `automation-edit` line** names `maxOpen` beside the constraints and priority of `startTask`: the most of the rule's tasks open at once, 1 or more, 3 when left out, past which an event wakes the first mate instead.
  It is the one home of that rule.
- **The `scheduled` wake's form for an event whose task could not be filed** now also carries a cap's reason, naming how many of the rule's tasks are open; its words are unchanged.
- The words add about 30 tokens where action lines are served, and none to the fixed context.
