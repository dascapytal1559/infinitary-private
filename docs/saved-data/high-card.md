# A High card's mark

`cards.priority_card` holds 2 on a card its author marked High (FORK.md, "One level on every card"), beside the 1 of an urgent card (`docs/saved-data-compatibility.md`, "An urgent card's mark").
The column and its number type are unchanged, so nothing is migrated and the format revision stays as it is.
A card's level itself is never saved: the host works it out from the mark, the task's priority and the app's own table each time it serves the card.
A build of this fork from before the High mark reads only the 1, so a card marked High is an unmarked one there, and comes back High here unless that build wrote it.
An upstream build leaves the column unread.
