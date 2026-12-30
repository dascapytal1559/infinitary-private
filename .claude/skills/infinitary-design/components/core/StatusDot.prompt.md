A 6px status dot for a dense list row, replacing a per-row Badge.
```jsx
<StatusDot tone="ok" label="signed in"/>
<StatusDot tone="ring" label="signed in · no reading yet"/>
```
No dot rests on its color alone; four shapes, in a 16-unit box drawn at 6px, say the state without it:

| Tones | Shape | Drawn |
| --- | --- | --- |
| ok, captain, busy | disc | `r=6.6` filled in the tone's own color |
| idle, ring | ring | `r=5.3`, 2.6 wide, in `--fg-3` |
| warn | hollow diamond | `M8 1.9 14.1 8 8 14.1 1.9 8z`, 2.6 wide, in `--warn` |
| danger | filled diamond | `M8 -.8 16.8 8 8 16.8-.8 8z` in `--danger`, its points past the box so it reads as large as the disc |

Under 10px draw only a ring, a disc or a diamond: a tick, a cross or a part-filled ring blurs.
A task's stage has its own shapes (`TaskStatusMark`), so no other row borrows them.
Tones: ok (cyan disc: signed in with a reading) · ring (signed in, nothing read yet - not measured, rate limited, unavailable) · warn (ember hollow diamond: a stale last-known-good) · danger (lava filled diamond: sign in again) · idle (the same ring: paused, its words telling the two apart) · busy (ember disc: work in flight on this row - a panel header while the task building it is still active, in the working crewmate's own heat) · captain (violet disc, `--captain`: the captain's own hold on this row - a task's browser while the captain has control of it).
Always pass `label`; it is the dot's only text.
Pass `nativeTitle={false}` only where those same words are already shown; the accessible name stays.
Pass `focusable` on a row whose state the dot alone says (an account, a forge sign-in): the dot is a Tab stop of its own and its words show in the label the app draws for an icon button, on the pointer's rest and the keyboard's focus alike, in place of the native title (readme, "Facts shown on rest").
Never pass it inside a control, which names the dot already.
Use it where a Badge per row would repeat the same word down the page; keep Badge for one-off states with room.
A panel's status mark is a StatusDot inside its own press target, which carries its words on rest and opens its details (`Panel.prompt.md`, "The status mark"); the dot there takes `nativeTitle={false}`.
