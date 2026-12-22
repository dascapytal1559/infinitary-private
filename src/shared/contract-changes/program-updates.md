# The programs the crew runs, and their updates

A home may ask a computer that runs work `inf:program-update:facts` (`programUpdateOrders`, `src/shared/programUpdates.ts`), with no arguments.
The computer answers `{ programs }`: each of Claude Code, Antigravity CLI and Codex CLI installed there, with the path of the copy its crew runs, that copy's version, the oldest version Infinitary there drives and the newest release its source names.
A home may ask it `inf:program-update:run` with `{ program, path }`, which runs that copy's own updater (`<path> update`) only while `path` is still the copy the crew runs there.
It answers `{ ok: true, version }` with the version read afterwards, or `{ ok: false, refused, output }`; on Windows it refuses `in-use` while a copy of the program runs, and the home asks again later.
A window or a phone may ask its home `inf:program-updates:status` for every computer's programs and `inf:program-updates:update` to start the updates it names, which answers at once with them under way.
A computer that does not list this change is never asked: its home lists it as needing an update of Infinitary first.
A home without this change answers neither request, and a window or phone shows no program updates.
