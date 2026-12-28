# Charges for active tasks

A build that learned what each allowance costs kept points per dollar in the settings row `allowance-prices`, keyed by login pool and window.
This build neither reads nor writes that row.
The row stays as it is, so an older build opened on the same record still ranks by its last prices.

A candidate's charge fact in `decisions.facts_json` keeps its shape and needs no migration:

- `windows[].points` holds the points set aside for active tasks (`docs/routing.md`, "Active tasks in the ranking").
- `source` is `all`, since tasks on every computer count.
- `activeTasks` is added, which an older build ignores.
- `pointsPerDollar` is absent; a row an older build saved still carries it and reads as before.
