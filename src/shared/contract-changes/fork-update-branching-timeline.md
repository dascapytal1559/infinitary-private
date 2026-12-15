The update status's `fork` part gains optional `tag` on each of its commits, naming the stable release tag (`vX.Y.Z`) that exact commit carries.
It also gains optional `upstream.base` (where main and upstream's main share history), `upstream.synced` (a merge of upstream the running build lacks) and the commit lists `builtCommits` and `unbuiltCommits`.
An older view ignores every new field and draws the timeline as before; an older core sends none of them, and a newer view draws the branching graph from the commits it has.
