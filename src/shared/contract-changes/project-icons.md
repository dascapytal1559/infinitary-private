# Project icons

A project view carries `icon`, the content hash of the project's icon, absent while it has none.
`inf:projects:icon` reads the picture by that hash, and `inf:projects:set-icon` sets or clears it.
An older home sends no `icon` and serves neither request, so a newer window or phone shows the project's initial and offers no change there.
An older window or phone ignores the field.
