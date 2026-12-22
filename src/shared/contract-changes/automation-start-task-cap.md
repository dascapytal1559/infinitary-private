Adds the optional `maxOpen` field to an automation rule's `startTask` (`inf:automation:list`, `inf:automation:save`, `inf:automation:state`, `inf:automation:apply`): the most tasks the rule keeps open at once, 1 or more, 3 when absent.
Adds the same optional field to `inf:automation:save`'s request.
Adds the optional `heldOpen` field to each run `inf:automation:history` answers: how many of the rule's tasks were open when its event came, at the cap, so the event went to the first mate.
A newer home leaves `maxOpen` out of each rule it sends a view that does not list this change, which reads a rule strictly, and refuses that view's save of a rule that has one, since the save would drop it; it leaves `heldOpen` out of the runs it sends such a view.
A newer view with an older home sends `maxOpen` only when it is not 3, and that home refuses such a save.
The iPhone and Android apps list this change in their hello, so their rule page and its Turn on review read the rule's real cap, and their history says why a held event went to the first mate.
