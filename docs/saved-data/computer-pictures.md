# Computer pictures

`devices/pictures.json` holds `{ "version": 1, "devices": { "<device id>": { "hash", "png" } }, "own" }`, and is written only once a picture is chosen.
An older build never reads the file and shows the box; the picture is there again once a newer build runs.
A desktop connected to this home that does not list `computer-pictures` gets its device list without `picture` (`unreadLook`).
The format revision stays at 1.
