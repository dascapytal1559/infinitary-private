# A message names the Settings page and item open in front of it

The captain asked whether the first mate can see the rule open in Settings when they write "this rule", and wanted it automatic; they approved the plan of INF-485, and INF-487 builds its desktop part.
A captain's message sent with Settings in front now brings `visible_settings_hint` in its context: the page, the open item's title and id, what "this rule" (or page, project, computer, program) means, that it is otherwise not necessarily the topic, and that it grants nothing.
Its one home is the context block (`settingsHintLine`, `src/core/orchestrator/openSettings.ts`), served only with such a message, at about 60 tokens; where several waiting messages share a turn it is a list with one line per message, each quoting its own.
Secrets and Integrations are named by their page alone.
The `show-settings` line's list of sections gains `jobs-and-programs` and `fork`, which its names now cover (Programs and Features), about 10 tokens of the fixed context.
No rule leaves any text.
