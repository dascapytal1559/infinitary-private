Settings → Projects holds a Groups box under the projects list: collections of projects the captain makes, each drawn as one ring on the home page, and each able to have directions kept for it (the captain's INF-486).

**The box.**
The uppercase micro label "Groups", then one `--text-sm` `--fg-3` line saying what a group is, over a box like the projects list's own.
One line per group, each a button the width of the box: its icon at 18 px where a project's is, or its letters on the same tile, so the names of both boxes line up, the group's name, then in quiet mono words how many projects and directions it holds ("5 projects · 3 directions"), and a chevron at the line's end.
Add group, a small secondary Button, ends the box.
A first mate's computer too old to keep groups draws no box.

**A group's page.**
A line, Add group and a group's name on a project's page open it in place of the list, with the project page's own Back and heading (`ProjectPage.prompt.md`).
Its one box holds, each on a hairline row:
1. Name, an Input at 260 px; a name another group has says so under the field, and Save waits.
2. The members: organizations, then groups, then projects added by hand, each with a small ghost Remove.
   An organization's row and a group's row say in `--text-xs` what they bring, and name their projects in mono under it.
3. Any project the captain has not confirmed, saying what it reads, with Let them count, or that a card waits.
4. Add to this group: one select with Projects, Organizations and Groups as its sections, and a small secondary Add.
   A group that would end up inside itself is not offered.

Nothing is saved until Save.
A change to the members lists, above Save, every direction each project would start or stop reading, by title and in the open, in a `--bg-2` panel with a `--line-2` hairline; projects that share a list share a panel.
While that list is read again it dims once 100 ms pass, and Save waits for it.
When the directions changed since the list was read, the new list shows with a line saying so, and nothing is saved.
Cancel (ghost) and Save (primary) end the box; both, and Escape, go back to the list with focus on the group's line.

**Its icon.**
A saved group's page holds a second box with the project page's own icon row (`ProjectIconRow`): the icon or the letters at 30 px, a line saying where it shows, Change, and Remove once it has one.
It saves at once, apart from the box above, which waits for Save.

**Deleting.**
The last box holds Delete this group.
While directions are kept for the group, Delete is disabled and the row says how many, with their titles folded under it.
Otherwise it turns into one question with Cancel focused, listing any direction of a group around it that its projects stop reading.

Every control is reached with Tab and draws the focus ring.
Remove puts focus on the select that adds, and Add returns it there.
