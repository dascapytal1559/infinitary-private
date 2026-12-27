# Direction model

A standing direction's rows, and each revision in its history, add the optional `model`: the model the captain wants for the work the rule describes, as a provider/id key or a model's own id.
`inf:knowledge:direction:set` accepts an optional `model` on add and revise; a revise without it keeps the current one, and null clears it.
A model row from `inf:models:slots` adds the optional `spent`: this computer's allowance for that model is used up, with when it resets if a reading says.
An older side reads neither, and a rule it revises over the channel keeps its model.
