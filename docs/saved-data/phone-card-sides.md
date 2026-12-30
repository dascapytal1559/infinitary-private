# The side each phone card was left on

Each iPhone and iPad keeps the open cards left on their thread in its own preferences,
under `card-sides-` and the computer's pin (`PhoneCardSides`,
`docs/ios.md`,
"A card's thread is on its back"):
each card's opening,
and the version its face last showed.
A phone with nothing saved,
as after an update,
opens every card on its face.
A value this version cannot read counts as nothing saved,
and an older app never reads the key.
A card's entry goes when the card closes,
the key goes with the last entry,
and forgetting the computer removes it.
The computer keeps nothing of it,
so no migration or saved-data format revision is needed.
