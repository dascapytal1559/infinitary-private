A card on the stage may carry `level`, `urgent` or `high`: how much it asks of the person, which a view draws as chevrons beside its badge; a card without it is Normal.
A card its author marked High also carries `highCard: true`, as an urgent one carries `priorityCard`.
A desktop view without this change gets a card without either field, in a push and in every answer that holds an open card, and draws no chevrons.
A phone ignores both fields until it reads them; every app card with a button now carries `workGoesOn`, so such a phone reads it as Decision.
A view that reads this change, talking to a home without it, draws the chevrons only on an urgent card, from `priorityCard`.
A crewmate's card handed over by the computer that runs it may carry `high: true`; a home without this change drops it, and the card takes its place as before.
