# Cards folded at the captain's ask close themselves

The captain asked whether ended cards can be closed for them, after six cards folded into one each needed its own Close.

What the first mate is now told, in `close_card`'s own description and parameters, its one home:

- The description gains: "When the captain asked you to fold cards into one, first revise the card that holds the content, then close each folded card with folded_into and answers_message, so it leaves their screen."
- `folded_into`: "Only with answers_message: the open card that now holds this one's content".
- `answers_message`: "Only with folded_into: the number of the captain's message asking for the fold, on that card or another of yours. It answers nothing".

No served sentence is removed or altered.
The fixed context grows by about 110 tokens.
