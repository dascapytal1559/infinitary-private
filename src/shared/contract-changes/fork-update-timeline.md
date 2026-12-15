The update status gains an optional `fork` part: where a build of the fork stands against its local main and upstream.
The update install request gains an optional `build` option that builds the fork's main without installing it.
An older view ignores both and reads the same status as before; an older core ignores `build` and installs what is ready.
