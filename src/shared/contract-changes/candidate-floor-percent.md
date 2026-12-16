A model's catalog row (`CatalogModelView`) and each weighed candidate in a task's model choice (`TaskDetail.modelChoice.candidates[]` and `dropped[]`) add an optional `floorPercent`, the near-floor percentage that applied to that model when it was scored (2 in a non-budget long cycle's last day, 10 otherwise).
Why this model reads each candidate's `floorPercent` for its bar's floor mark and near-floor words, falling back to `ModelChoice.floorPercent` when absent.
An older side ignores the field and draws every candidate against `ModelChoice.floorPercent`, as before.
