# An administrator step runs from its card

A required action's terminal gains `administrator: true`: the whole command runs as root and is written without sudo, and on a Mac or a Linux computer the captain can run it by typing their password on the step's card.
The captain asked for the password to be entered securely in the app, and approved this plan.

What the crew and the first mate are now told:

- The fleet-work text (both personas): a step needing an administrator marks its terminal administrator, writes it without sudo and asking nothing once it starts.
- `emit_card`'s `required_actions` description: `terminal` takes `administrator?`.

The host holds the rest: it refuses administrator on a Windows computer, draws the password field only in a Mac window or on a phone that lists the change, and hands the password to sudo's own prompt alone.

The words cost about 40 more tokens in each persona's fixed prompt and about 35 more on the `required_actions` description.

Served sentences altered (`node scripts/served-sentences.ts`):

1. prompt, the fleet-work text in both personas: "… with its folder and version pinned when the command reads the project's files; where the project has no rule …" now reads "… with its folder and version pinned when the command reads the project's files; mark it administrator, written without sudo and asking nothing once it starts, so the captain can also run it by typing their password on its card; where the project has no rule …". Mark: kept, one clause added.
2. tool emit_card · required_actions, and command infinitary-card-axi emit · --required-actions, which serve one description: "… version?: the full commit the folder must be at}, which the card shows whole …" now reads "… version?: the full commit the folder must be at; administrator?: true, on Mac or Linux only, runs it all as root, written without sudo, and the captain may type their password on the card}, which the card shows whole …". Mark: kept, one field added.
