Adds the optional `maxOpen` field to an automation rule's `startTask` (`inf:automation:list`, `inf:automation:save`, `inf:automation:state`, `inf:automation:apply`): the most tasks the rule keeps open at once, 1 or more, 3 when absent.
Adds the same optional field to `inf:automation:save`'s request.
A newer home leaves `maxOpen` out of each rule it sends a view that does not list this change, which reads a rule strictly, and refuses that view's save of a rule that has one, since the save would drop it.
A newer view with an older home sends `maxOpen` only when it is not 3, and that home refuses such a save.
The iPhone and Android apps list this change in their hello, since their Settings pages read a rule's `startTask` and send it back whole.
