# An urgent card

The captain found two red labels, Priority and Attention, that looked alike, and `priority` had been set at night for a phone's passcode.
They approved one plan: the card reads Urgent, Attention turns amber, and a card is urgent only for what cannot wait.

- **`emit_card`'s `priority` description** now calls it an urgent card and gives the whole rule: something the captain runs is down or being harmed now, or someone has access they should not; the crew tried and cannot fix it without them; and it cannot wait until morning.
  A card about something they asked to be alerted about is urgent too, and nothing else is: never a passcode, a sign-in, an approval or finished work.
  This replaces "Only when the captain must act within minutes", which a passcode request met.
  That description stays the rule's one home (`CARD_PARAMS.priority`); no persona prompt repeats it.
- **The `notifications` action line** says urgent card where it said priority card, as Settings and the phones now do.
- The parameter, the action's `cards: priority` value and what the host does with either are unchanged.
- The words add about 70 tokens to the first mate's fixed context, and none to a crewmate's, whose `emit_card` has no `priority`.

## Served sentences removed or altered

From `node scripts/served-sentences.ts` against this change's base; the second is an action line, served from its own text and marked by hand.

1. `emit_card` `priority`: "Only when the captain must act within minutes: pins the card first and notifies them."
   Its effect is kept in "Marks an urgent card: pinned first, and the captain is notified with sound"; its test, "must act within minutes", is dropped on purpose for the rule above.
2. `notifications` line: "Only a priority card plays a sound."
   Kept, as "Only an urgent card plays a sound."
