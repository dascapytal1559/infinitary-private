# How far a card's thread was read

A card's thread (`cardThreadSchema`), answered or pushed, may carry `readThrough`: the id of its newest message the captain has read on any device, 0 before the first.
The new request `inf:cards:thread-read` names a card and the newest message that showed; the home moves the mark forward only, and pushes the thread when it moved.
A desktop view reads a thread strictly, so the connection leaves `readThrough` out for one whose hello does not list `card-thread-read`; a phone ignores a field it does not know.
A home from before sends no `readThrough`, and a view that finds none sends no `inf:cards:thread-read` and counts new lines by itself, as before.
