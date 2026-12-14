# Short work titles the home page draws over each crewmate

The home page labels each crewmate with its model, which does not say what the crewmate is doing.
The captain approved drawing the work in two or three words over it, written by the first mate, after comparing it with words cut from the longer title, which read badly: a cut keeps the start of a sentence, not its subject.
The host keeps the short title in the task's shape (`short_title`), refuses one past 24 characters whole, and never makes one itself (`docs/task-record.md`, "A task's short title").

What the first mate is now served:

- `create_task` takes `short_title`: the work in two or three words for the home page, at most 24 characters, written by the first mate and never the title cut short, always given, and given again with a new title.
- `spawn_crewmate` and `update_task` take the same parameter and point to `create_task`'s; `update_task` sets it on started work too, and an empty one clears it.
- `update_task` `start_plan`'s `changes` carries each part's `short_title` beside the reading of the words sent with an approval, so a plan's parts get theirs in the call that files them. The start-plan guide says the shape, and that a part those words do not change carries only its id and short title.
- A refusal of a short title past its room names the room and the length.

Homes: the rule's one home is `create_task`'s `short_title` parameter; the shape inside `changes` is the start-plan guide's.
How many words it holds, and what they are, stay the first mate's judgment; the host holds only the typed room.

Served sentences altered: one.

1. tool `update_task` · `start_plan`
   - Before: changes: your reading of words sent with the approval, shaped as the start-plan guide says.
   - After: changes: each part's short_title and your reading of words sent with the approval, shaped as the start-plan guide says.
   - Mark: kept

The new words cost the fixed part about 115 tokens by the app's count.
Crewmates are served nothing new.
