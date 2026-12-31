# The changes behind "+N" as a card

A new request, `inf:build-changes:show` with the stretch of the fork's update graph that was pressed and the two commits it runs between, puts the card listing that stretch's changes in front and answers its id.
One card lists what a build brings and one what upstream has that a build does not bring; a later press shows the same card again, or replaces its list when the commits moved.
A fork build's update status takes a new optional field, `buildingCommit`, the commit the build under way takes.
An older home has no such request, so a press there says the changes could not be shown.
An older core sends no `buildingCommit`, so the card of a build under way lists up to local `main`.
