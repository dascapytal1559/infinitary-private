# A crew level's default reasoning is fixed again

The captain asked for the setting to go: "I mean what if we just removed default reasoning in these tiers? Like how we don't have a default reasoning for individual models. within them."
This takes back `crew-level-reasoning.md`.
The `crew-level-reasoning` catalog line in `app_state` is gone, so the first mate no longer reads or changes a level's default.
A model on Auto follows its level's built-in value: Extra high for On demand and Hard, Medium for Normal and Simple.
`crew-reasoning` still sets one model's reasoning in one level, and a task's own reasoning still comes first.
No other served sentence changes, and nothing is added to the fixed context.
