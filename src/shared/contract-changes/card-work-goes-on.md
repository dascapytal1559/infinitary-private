A card on the stage may carry `workGoesOn: true`: the app wrote it to ask for something while work goes on, so it reads Decision and not Attention.
A desktop view without this change gets such a card without the mark and reads it as Attention, as before; a phone ignores the field until it reads it.
A phone talking to a home without this change never gets the mark, so it reads every app card with a button as Attention.
