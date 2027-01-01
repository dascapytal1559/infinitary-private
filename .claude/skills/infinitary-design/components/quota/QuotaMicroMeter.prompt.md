One quota window as an instrument on a single line: "WEEKLY ▬▬▬┃▬ 62%".
The row form of QuotaMeter, for listing every window of an account side by side.
```jsx
<QuotaMicroMeter label="weekly" percentRemaining={62} pace="on_pace" resetText="resets Fri" clockPercent={38}/>
<QuotaMicroMeter label="session" percentRemaining={22} pace="ahead" stale/>
```
Same semantics as QuotaMeter: ≤10% forces danger, "ahead" warns, "behind" is calm, `clockPercent` draws the linear-pace marker.
Differences by design: the label NEVER truncates (it is what tells two bars apart), the reset note rides only the label the app draws on rest, and the percent tints warn below 50 and danger below 20.
A meter with a reset note is a Tab stop of its own: the pointer's rest or the keyboard's focus shows `weekly resets Fri` in the icon button's label (readme, "Facts shown on rest").
The meter is one picture to assistive technology, named by its window, what is left and the reset: `weekly 62% left resets Fri`.
`stale` dims the bar and number to tertiary - a last-known-good that must not read as current headroom - and the host says the age ("as of 3h ago") in the row's verdict slot.
An unread window shows "–", never 0.
Lay several in a wrapping flex flow with `gap: 6px 16px`, and end the flow with the row's one verdict in mono `--text-xs`, when it has one: `empty now` (danger) / `as of 3h ago` (warn) / `kept for first mate` and `paused` (neutral).
An allowance with anything left says nothing there, even when it will run out before its reset: the account's score, in its own column before the row's menu, says how it stands.

**The score column** (Settings → Intelligence): 60px, right-aligned, `--text-base` mono with one decimal below 10 and none from 10, under the quiet head "Score".
The account a new task gets carries `next` in 11px mono `--accent` directly above a `--fg-1` figure at weight 600, which keeps the size, right edge and height in the row of every other figure; the others are `--fg-2`, and a dash, a 0 or an account no level uses is `--fg-3`.
A narrow list keeps the score on the name's line, before the menu.
