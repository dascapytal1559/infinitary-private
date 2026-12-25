A list page: how Settings shows a registry, a kind of thing a person has many of and opens one at a time, such as Programs, Features, Runbooks, Automation and Knowledge (the captain: "a list plus detail view").
Knowledge fills it with its own graph and inspectors (`components/knowledge/KnowledgeBrowser`).

**The two sides.**
The page fills the Settings card from its title bar to its edges, beside the tab column: the list on the card's own ground, then a `--line-1` edge, then the open entry on `--bg-1`.
Each side scrolls on its own, and the message box under the card stays usable.
The list is 284 px wide at first and the person drags its edge; one width serves every list page.
The list is never under 240 px, nor the entry under 360 px.
Under 720 px of page there is one side: the open entry takes the list's place, under a ghost Back button with a chevron and the section's name.

**The head.**
Find, 32 px tall, names how many it looks through ("Find in 16 programs"), so no count stands anywhere else.
At most one 28 px icon action stands beside it; a second one belongs in the open entry.
A page that holds more than one kind of entry, as Knowledge holds rules, findings, concepts and the graph, puts one row of views under Find, its left edge on Find's: each view 26 px tall at `--text-sm` in `--fg-2` with its mono count, the shown one on `--accent-dim` in `--fg-1` at 500, edge to edge.
When the list is too narrow for every count the counts go, then the row wraps; a view's name is never cut.
Find then names the shown view ("Find in 27 rules"), and the overview is that view's.
A line about the whole page, such as a read that failed, stands under them at `--text-sm`.

**The list.**
Groups follow each other, each head the group's name with its mono count, at `--text-sm` in `--fg-2`, and the head stays in sight over its rows.
What needs a look comes first, in a group of its own, and a thing stands in one place only.

**A row.**
A page gives all its rows one line, 30 px tall, or two, the second at `--text-sm`: never some of each.
The name is one line, cut with an ellipsis.
The second line says the one thing that differs: the reason in the warning color on one that needs a look, otherwise the schedule, led by the state where the schedule does not already imply it.
A page offers that line in several wordings, longest first, and the row takes the longest that fits, so only the shortest is ever cut; the whole one shows on rest.
A mark may lead a row: a filled `--accent` dot for on, a hollow one for off or waiting, an amber diamond for one to look at, always with its words beside it.
No label, badge or time stands at a row's end; only a mark the person set does, such as a star, and Off, in mono `--fg-3`, on a one-line page whose rows are mostly on, such as Runbooks.
The one control there is the arrow of a row that holds rows (below).
A kept record, such as a superseded feature, has its name in `--fg-2`.
The open row is on `--accent-dim` with its name at 500; hover is `--bg-3`.

Controls that turn a long list's pages stand under its last row.

**Rows under a row.**
An entry that holds files, such as a runbook, unfolds them as a tree under its row, one entry at a time.
A press on the row opens the entry and unfolds it, and never folds it; the arrow at the row's end folds it and leaves the open entry alone.
The arrow is the rail panel's chevron (`PanelExpandChevron`), shown on an unfolded row and on the row under the pointer or the focus, so every row of such a page keeps 30 px at its end.
A read slower than 100 ms turns a ring on it, and a failed or empty one is said under the row.
Rows under a row are 26 px at `--text-sm` in `--fg-2`, 14 px in for each level, with one `--line-1` hairline under the entry's mark: an exception to the page's one row height.
Files come before folders, each by name; a folder holding only one folder shares its row.
Folders start open, and their own arrow turns as they close.
The row whose page is shown is on `--accent-dim` in `--fg-1` at 500; its entry's row keeps its name at 500 and gives up the ground.
A picked row's page takes the entry's place, under its name and where it stands, with Close.
The row pressed stays where it was on the screen when rows above it fold.
On a page with one side there are no arrows in the list: the same tree stands on the open entry under its own heading.

**The open entry.**
Its title at 18 px over one line of state, with its actions at the end of the title's line: "Ask about this" first, then the page's own.
In an entry 460 px wide or less the actions move under the title.
A reason to look stands under them on `--warn-dim`, then what it is in plain words, no wider than 66 characters, then its facts, a term beside each value; a fact with nothing to say is left out.

**The overview.**
With nothing open, the entry's side shows the total in display type, one line on it, the page's actions that act on no one entry, such as Make your own or Pause all, and what is worth opening first, such as what runs next or what is off.
On a page with one side it follows the list.

**Waiting.**
What is on the page stays until an asked-for answer arrives, faint after 100 ms while the pressed action's own icon lights and turns, and then changes in one step.
A failed read says so under Find and leaves the list as it was.

**Keys.**
Find, the action, the list, the edge and the open entry are the Tab stops, the list one of them.
In the list, ↑, ↓, Home and End move through the rows and open each as they go; on a page with one side they only move, and Enter opens.
Where rows hold rows, the arrows walk every row in sight without unfolding any; → unfolds a row or steps into it, ← folds it or goes to the row it stands under, and the two swap right to left.
In Find, ↓ goes to the list.
Esc empties Find, then closes a page shown from under a row, then the entry, landing on its row; the next one leaves Settings.
On the edge ← and → move it 16 px, Home and End go to its limits, and Enter or a double press gives the first width back.
