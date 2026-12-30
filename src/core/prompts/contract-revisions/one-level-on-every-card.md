# One level on every card

Every card now has one level, Urgent, High or Normal, that says how much it asks of the captain, drawn as the task priority's chevrons in place of the Attention and Urgent labels.
The captain chose the levels in an approved plan: Urgent wakes them, High notifies them and never wakes them, and Normal notifies nobody.
They then confirmed the words as a rule for tasks and cards alike: rank each one Urgent, High or Normal, and never Low.

What the first mate and a crewmate are now told, each rule in one home:

- `emit_card`'s new `high` parameter, for any author: when a card is High (it waits on the captain and blocks other work, or it is news they asked to hear), that a card waiting on the captain is High by itself when its task is high or urgent, that only the first mate's test for waking them makes one Urgent, that an unrequested note is Normal, and that a revision without it drops the mark.
- `emit_card`'s `priority`, the first mate's alone: that it marks the card Urgent and wakes the captain. The test for it is unchanged, and an ask of the captain's to be woken still passes it.
- `create_task`'s `priority`, which `update_task` shares: a task is urgent by the test of an Urgent card, high by the test of a High one and normal otherwise, and never low. A crewmate files its follow-ups at high or normal already, so its words stay as they are.
- The `notifications` action of the first mate's `app_change`: its narrower choice reads as Settings does, Urgent and High cards, where it said urgent cards alone.

The app's own cards take their level from its table, so no agent is told about them.

The altered served sentences, from `node scripts/served-sentences.ts`:

Crewmate, removed or altered sentences: 0.
Added: the sentences of `high`.

First mate, removed or altered sentences: 3.

1. `emit_card`'s `priority`
   - Before: Marks an urgent card: pinned first, and the captain is notified with sound.
   - After: Marks the card Urgent, which wakes the captain: pinned first, notified with sound.
   - Mark: kept, and it says what the mark is for.
2. `emit_card`'s `priority`
   - Before: Or when they asked to be alerted about it.
   - After: Or when they asked to be woken for it.
   - Mark: kept; news they asked only to hear is High.
3. `create_task`'s `priority`
   - Before: 0 urgent, 1 high, 2 normal (default), 3 low; P0 to P3 name 0 to 3
   - After: 0 urgent (it passes the test of an Urgent card), 1 high (it blocks other work, or is news the captain asked to hear), 2 normal (default, everything else); never use 3 low; P0 to P3 name 0 to 3
   - Mark: kept, and it adds the test of each level.

Cost: the first mate's fixed context grows by about 150 tokens across three tool parameters, and a crewmate's by about 120 for `high`; both stay within their budgets (`tests/firstmate-fixed-context.test.ts`, `tests/crewmate-fixed-context.test.ts`).
