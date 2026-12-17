# A priority card

The captain asked for a way to be told, and shown first, when something needs them within minutes, such as an incident the first mate triaged.
`emit_card` now takes `priority: true` for the first mate alone; a crewmate's `emit_card` does not offer it.
The parameter's description says when to set it: only when the captain must act within minutes. It pins the card first and notifies them, and a revision without it unpins the card.
The host saves the card in a priority band above every other, plays the system sound with its Mac notification and sends its phone push at once; the first mate is told nothing more about any of it.
The parameter adds one short sentence to the fixed context, about 30 tokens.
Its one home is the parameter's description (`CARD_PARAMS.priority`); no persona prompt repeats it.
