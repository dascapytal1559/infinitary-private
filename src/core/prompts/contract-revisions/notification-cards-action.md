# Which cards notify

The captain asked for notifications for priority cards alone, with sound, and to be able to choose.
Settings now offers priority cards only (the default), every card, or off, and the `notifications` action sets the same choice, so the captain can also ask for it in words.

- **The `notifications` line** now says what each value does: `cards` priority or every turns notifications on for those cards, and `enabled` false turns them off.
  It says only a priority card plays a sound, and that phones follow their own setting.
  This line is the one home of that rule.
- `{ enabled: true }` alone, as before, turns notifications back on for the cards chosen before.
- **The action's current value** answers `enabled` and `cards`, where it answered `enabled`.
- The words add about 60 tokens where action lines are served, and none to the fixed context.

## Served sentences removed or altered

`node scripts/served-sentences.ts --base` this change's base found none in the prompt or tool schemas, since action lines are served from their own text; this is the altered sentence, marked by hand.

1. `notifications` line: "Turn notifications on or off when asked."
   Kept in meaning: "either of which turns notifications on; enabled false for none" says both, beside the new choice.
