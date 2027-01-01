# Four card levels

A card's level is now Disaster, Urgent, High or Normal, as the captain's alert policy ranks what may interrupt them.
What was Urgent is a Disaster and what was High is Urgent, and High is a new level between Urgent and Normal.
A Disaster wakes the captain, Urgent notifies them and never wakes them, High goes ahead of their Normal cards and notifies nobody, and Normal is everything else.
The captain approved the four levels in a plan and chose four over three.

What the first mate and a crewmate are now told, each rule in one home:

- `emit_card`'s new `urgent` parameter, for any author: what `high` said before, with the policy's test. A card is Urgent when something the captain runs is down or being harmed now, or someone has access they should not, and the crew cannot fix it without them, or when it is news they asked to hear. A revision without it drops the mark.
- `emit_card`'s `high`: a card that goes ahead of Normal cards, for a quick approval or a decision that blocks other work, and notifies nobody. A card waiting on the captain is High by itself when its task is high or urgent, as before, and that no longer notifies them.
- `emit_card`'s `priority`, the first mate's alone: that it marks a Disaster. The general test for it is unchanged, and a narrower rule the captain keeps for what may wake them now comes before it: an incident that rule leaves out is Urgent, which notifies and never wakes. No person's own rule is written in.
- `create_task`'s `priority`, which `update_task` shares: a task is urgent by the test of a Disaster or an Urgent card, and high when it blocks other work. News the captain asked to hear passes the Urgent test now, so it left the words for high.
- The `notifications` action of the first mate's `app_change`: its narrower choice reads Disaster and Urgent cards, as Settings does.
- The wake that tells an author their card put off with Not until comes back: the card reaches the captain when the turn ends. It no longer says on top of the stack, since the card is first only among the cards of its kind and level.

The app's own cards take their level from its table, so no agent is told about them.
A call that still passes `high` for a card that should notify puts up a High card, which notifies nobody.

The altered served sentences, from `node scripts/served-sentences.ts`:

Crewmate, removed or altered sentences: 3, all of `high`.
First mate, removed or altered sentences: 5, the same three of its `emit_card` and two more.

1. `high`
   - Before: Marks the card High, which notifies the captain and never wakes them: it waits on them and blocks other work, or it is news they asked to hear.
   - After, `urgent`: Marks the card Urgent, which notifies the captain and never wakes them: something they run is down or being harmed now, or someone has access they should not, and the crew cannot fix it without them; or it is news they asked to hear.
   - After, `high`: Marks the card High, which goes ahead of their Normal cards and notifies nobody: a quick approval, or a decision that blocks other work.
   - Mark: changed; the notifying mark is `urgent`, and a card that only blocks other work no longer notifies.
2. `high`
   - Before: Leave it out otherwise: a card that waits on them is High by itself when its task is high or urgent, and only the first mate's wake test makes one Urgent.
   - After: Leave it out when its task is high or urgent, which makes a card waiting on them High by itself.
   - Mark: kept, and dropped "only the first mate's wake test makes one Urgent", which is now `priority`'s own sentence about a Disaster.
3. `high`
   - Before: Any other card, an unrequested note included, is Normal and notifies nobody.
   - After: Any card with no mark and no such task, an unrequested note included, is Normal.
   - Mark: kept; that only an Urgent card or a Disaster notifies is said by each mark.
4. `emit_card`'s `priority`
   - Before: Marks the card Urgent, which wakes the captain: pinned first, notified with sound.
   - After: Marks the card a Disaster, which wakes the captain: pinned first, notified with sound.
   - Mark: kept, renamed.
   - Added after the test: A narrower rule of theirs for what may wake them comes first: what it leaves out is Urgent.
5. `create_task`'s `priority`
   - Before: 0 urgent (it passes the test of an Urgent card), 1 high (it blocks other work, or is news the captain asked to hear), 2 normal (default, everything else); never use 3 low; P0 to P3 name 0 to 3
   - After: 0 urgent (it passes the test of a Disaster or Urgent card), 1 high (it blocks other work), 2 normal (default, everything else); never use 3 low; P0 to P3 name 0 to 3
   - Mark: kept, and news the captain asked to hear moved to the Urgent test.

Cost: the first mate's fixed context grows by about 70 tokens across three tool parameters, and a crewmate's by about 50 for `urgent` and `high`; both stay within their budgets (`tests/firstmate-fixed-context.test.ts`, `tests/crewmate-fixed-context.test.ts`).
