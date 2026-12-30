# A failed turn that was an app error

A crewmate's failed turn on a task's timeline may carry `appError: true` in the event's `data`: the app, its client or a tool ended the turn, not the provider (`docs/inbox.md`, "An app error").
The first mate's waiting wakes about such a turn may carry `beside`, with the labels of the task's registered stops.
Both are optional keys inside JSON the record already keeps, so they need no migration and the format revision stays 1.
A failure or a wake saved before the keys existed has none and reads as the provider's, as it did.
An older build ignores both: its feed line, status and wakes then name the provider for that failure, and `unstick move` may offer another model of the same provider.
