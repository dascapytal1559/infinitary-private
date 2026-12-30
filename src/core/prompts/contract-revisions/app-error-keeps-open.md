# An app error keeps a task open

The approved plan on a task closed by an app error, with the choice to keep the task open.
Before, a crewmate's turn that threw an error nobody decided closed its task as failed, which ran its registered stops and deleted its temporary folder under live work; a client whose exit came as a failed turn was told as the provider's failure.

Now only the turn ends.
`outage-failed`, `outage-still-down`, `provider-stuck` and `outage-recovered` say an error of the app, its client or a tool failed the turn, not its provider, whenever that is so.
The first and third say the task stays open and name its registered stops by label.
The third goes out at the same error three times in a row, with the answers a repeated provider refusal has; `unstick move` is offered off the provider only, since its other models run on the same client.
`task-failed` goes out only for a task whose change has merged, or whose record another close already ended.
A crewmate's retry line and its carry-on notice no longer say its provider failed the earlier turn, since either side may have; a conversation restarted after repeated app errors says so.
The wakes are the rule's one home, so the first mate's fixed context does not grow.
Which tasks `unstick` takes is said by the wake that offers it alone: the tool's description and the two refusals listed the kinds and left an app error out.

Sentences altered in the fixed context (`node scripts/served-sentences.ts`):

1. tool update_task · unstick
   - Before: For a provider-stuck, crash-held, spent-allowance or full-conversation task: the way its wake names.
   - After: For a task whose wake offers it: the way that wake names.
   - Mark: moved; the `provider-stuck`, `crash-held`, `provider-cut-off` and `turn-failed` wakes each name the task and its `unstick` way.
