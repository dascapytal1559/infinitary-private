# An Urgent or High card's mark

`cards.priority_card` holds 2 on a card its author marked Urgent and 3 on one its author marked High (FORK.md,
"One level on every card"),
beside the 1 of a Disaster card (`docs/saved-data-compatibility.md`,
"A Disaster card's mark").
The column and its number type are unchanged, so nothing is migrated and the format revision stays as it is.
The numbers 1 and 2 are older than the names: a card saved while 1 was called Urgent and 2 High keeps its number, and is a Disaster or Urgent here.
A card's level itself is never saved: the host works it out from the mark, the task's priority and the app's own table each time it serves the card.
A build of this fork from before the 3 reads it as no mark,
and one from before the 2 reads only the 1,
so a card marked with a number it does not know is an unmarked one there,
and comes back with its level here unless that build wrote it.
An upstream build leaves the column unread.
