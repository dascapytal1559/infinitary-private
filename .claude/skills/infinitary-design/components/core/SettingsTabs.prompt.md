Settings' tabs: one vertical column on the left of the Settings page, the shown section beside it.

**The page.**
On the desktop the page is the body of the Settings card, a Full card on the stage above the message box (`docs/renderer.md`, "Settings on the stage"); its header holds the title Settings and the card's own buttons.
The page is one centred column the width of the widest section plus the tab column, and it stays the same width whichever tab is shown, so the tabs never move when the section changes.
The page keeps a scroll bar's room whether or not the shown section scrolls, so a scroll bar that takes room neither moves the column nor narrows the section when it comes and goes.
The tab column is 168 px wide at the column's left gutter, then 32 px of room, then the section, left-aligned and no wider than its own width (760 px standard, 1080 px wide).
A narrow window shrinks the section, never the tab column; at the smallest window the section still has 700 px.
The sharing ask, when it shows, stands at the top of the section, beside the tab column, so nothing above the column scrolls away and takes the column with it.

**The column.**
A search field heads the column, then `--space-3` of room, then the tabs, stacked top to bottom in the registry's order with 2 px between them, and `--space-4` more before Projects and before Integrations, so space alone parts them into the window, the work and what it connects to, with no label or line; the whole column stays where it rests, to the pixel, while the section scrolls beside it, and scrolls on its own when it is taller than the card.
A wheel over the column or its field moves only the column, never the section, whether or not the column can scroll.
The field's top lines up with the section's first label or box.
The section never repeats its tab's name: General, Appearance, Panels and Keyboard open on their first row, and a section keeps a heading only where it holds something the tab does not say, such as an info mark or a second section.
There is no heading over the column and no line beside it: the chosen tab's fill and the room between them part the two.

**The fork's group at the bottom.**
This fork stands Runbooks, Automation, Programs, Knowledge and Features last in the column, after Devices and Observe, in that order (`REGISTRY_SECTIONS`, `settings/forkSettings.tsx`), so Usage follows Intelligence.
The room above Runbooks is `--space-4` in all instead of 2 px; it is the group's only mark, with no heading, no line and no word, and it is neither a Tab stop nor a step for the arrows.
Upstream's column has no group at the bottom: Runbooks sits right after Intelligence, then Usage and Automation.

**The search field.**
A plain `Input` at its default size, the column's full width, its placeholder and its name "Find a setting", with no icon and no key hint.
It is a door, not a filter: it never narrows the tabs.
Typing in it opens command search on Settings' rows alone with the words typed so far (`CommandSearch.prompt.md`), and a click, Enter or ↓ opens it empty; the field itself stays empty.

**A tab.**
One row, 32 px tall, the column's full width, `--space-2` by `--space-3` of padding, `--radius-s`, its label at `--text-base` / 500, left-aligned on one line and cut with an ellipsis if a long label ever needs it.
A tab that wears the Fork mark is the one exception: where its name and the mark do not fit side by side, as Knowledge in French, the name keeps its line and the mark goes under it, so that tab stands about 44 px tall.
At rest the label is `--fg-3` with no fill; under the pointer it lifts to `--fg-2` on `--bg-1`.
On the see-through window the label rests at `--fg-2`, hover fills `--bg-1` at 35% and the chosen tab `--bg-1` at 55% (below).
The chosen tab is `--fg-1` on `--bg-3`, since the card is raised on `--bg-2`, with a 2 px `--accent` bar on its left edge, inset 6 px top and bottom - the page's one accent at rest.
Colour and fill change over `--dur-fast`; the bar is a cut.

**A fork's own setting.**
A setting only this fork has is marked with `Badge` in the accent tone, holding the word Fork, after its name, with 0 5 px padding and a 1.3 line height so the title's line keeps its height.
Where every row of a section is the fork's, the section's label carries the badge and its rows do not.
Command search shows it after the name of a fork-only Settings result.
On the iPhone, iPad and Android, `PhoneMark` draws the same word after a fork section's or a fork setting's name, in the micro type and the accent on a 14% accent fill with a 4-point radius.
It is not a Tab stop and has no label on rest, and it is the one accent besides the chosen tab's bar that a Settings page draws at rest.

**A landed row.**
When a card, the first mate or a panel opens Settings at one row, that row is marked as Intelligence marks an account row a card lands on: an `--accent-dim` fill and a 2 px `--accent` bar on its leading side that stops a corner's radius short of each end, while the tab's bar stays; the mark leaves over `--dur-quick` once focus or a press leaves the row, a cut when motion is off.
A row the window does not draw is named instead by one line at the section's top, at `--text-sm` in the section's quiet text color, with no box and no accent.

**Keys.**
The search field is a Tab stop of its own, just before the tabs; reaching it opens nothing.
The tabs are one Tab stop on the chosen tab, and one of the parts F6 moves between. ↑ and ↓ move to the previous and next tab and show it, wrapping around; ← and → do the same, so the keys from the old row still work; Home and End go to the first and last.
The keyboard draws the focus ring around the whole tab row, over its fill.

**On the see-through window.**
The Mac's see-through window (`html[data-window-material="translucent"]`, the app's `docs/translucent-window.md`) shows the desktop behind Settings, so Settings is retuned there and only there.
While Settings shows, the body's one tint rises to at least 65%, fading over `--dur-med` and back on leaving; a Window wash already stronger is kept.
Every box in the section fills with its `--bg-1` or `--bg-2` at 55%, so it takes the hue behind it instead of standing as an opaque slab.
Neighboring Settings rows join into one box per section: the rows keep their padding, lose the 12 px gap and their inner corners, and are parted by `--line-1` hairlines.
Quiet text - tab labels at rest, section labels and row descriptions - is `--fg-2` instead of `--fg-3`.
Opaque windows, Reduce transparency included, keep solid `--bg-1` boxes one per row, `--fg-3` quiet text and the chosen tab on `--bg-2`.
