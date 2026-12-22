# The first mate sets a project's icon only when asked

`app_change`'s `project-icon` line now says to set or clear an icon only when the captain asks, from the picture they name or the repository's own app icon or favicon, and that a project without one shows its key.
The `project-icons` wake is gone, and the line no longer asks for an icon when the first mate sets up a project.
Kun's design pass on the fork's features, row 46, which the captain answered yes: the first mate picking icons for projects nobody asked about was machinery for a rare event.
The line is still read through `app_state`, so the fixed context does not change; `node scripts/served-sentences.ts` lists no removed or altered served sentence.
