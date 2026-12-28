A home that is a build of the fork answers two new requests about its own update from any paired view (`src/shared/homeUpdate.ts`), which `inf:home-update:install` never stands in for.
`inf:home-update:restart-offer` reads local main now and answers the one commit, the running work and the background jobs a confirmation would cover, with an id that lasts ten minutes; it changes nothing.
`inf:home-update:restart` takes that id with both commits, once, and the home builds, saves and restarts by itself; the same confirmation sent again answers the run it started.
Both have `reach` `views`, and both pass the read-only gate (`READ_ONLY_ASKS`), so a view asks them across a version split.
The home's update status gains the optional `restart`: the running commit, local main, whether main is ahead, and the run under way or how the last one ended.
`inf:home-update:later` also cancels that run until the installer has the build.
A home without this change, or one that is no build of the fork, sends no `restart`, and a view shows no Restart to latest for it; a view never sends the older install in its place, which could install a build made from an older commit.
A view without this change reads the run as the update it shows already, building or saving, and its Update later cancels it.
A view reads a home on `HOME_UPDATE_FOLDED` or later by its major for this change, as it does for `home-update`, and still needs the `restart` field.
