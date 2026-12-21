Adds the optional `startTask` field to an automation rule (`inf:automation:list`, `inf:automation:save`, `inf:automation:state`, `inf:automation:apply`): the constraints and priority of the task an event rule starts on each event, instead of waking the first mate.
Adds the optional `startTask` field to `inf:automation:save`'s request, null to have the rule wake the first mate again; absent keeps the rule's ending.
A newer home leaves such a rule out of the list for views that do not list this change and refuses their changes to it, since they would offer Turn on for it without showing what it starts.
A newer view with an older home gets no `startTask`, so every rule there wakes the first mate; that home refuses a save that carries the field.
The iPhone and Android apps list this change in their hello, since their Settings pages read `startTask` from the same views.
