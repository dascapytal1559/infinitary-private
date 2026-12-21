# The first mate sets a group's icon when asked

`app_change`'s `project-icon` takes `groupId` in place of `projectId`: a project group's icon, drawn in the middle of its ring on the home page.
The captain's ask: "Can we get project groups an icon as well?"
A group has no repository, so its picture is a whole path, such as one the captain attached, and the first mate sets one only when asked: no wake names a group without an icon, and its letters stand in.
`project-group`'s current groups say `hasIcon`.
Both lines are read through `app_state`, so the fixed context does not grow.
