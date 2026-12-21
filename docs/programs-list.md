# The programs list

Settings → Programs is the fork's one place to see every program the person runs on their computers: listeners, scheduled jobs, servers, containers and the rest (the captain's approved plan: "one place to track all of our engineering related jobs and programs").
It reads a list the person installed and draws it; it starts, stops and changes nothing.
A task's own script-driven steps are another thing with a like name (`docs/programs.md`).

## Where the list comes from

The list is a command of the person's own at `.local/share/programs/programs` under the home folder of the first mate's computer.
`programsListAt` (`src/core/programs/programsList.ts`) runs it with `--json` through `runBoundedCommand`, so it starts from the home folder with `hostEnv()` and no input, and everything it started is stopped at 60 seconds or 8 MB of output.
A list that asks several computers over the network can take some seconds, so the window and the phone show the last reading at once and run the list when the section opens and at each Refresh; asks made while one runs share its answer.
Nothing else runs it, and no reading is saved to disk: the app holds the last one until it quits.
Where no executable list stands at that path, Settings has no Programs section.

## What the list must print

One JSON object, whose shape is `programsReadingSchema` (`src/shared/programs.ts`), `"schema": 1`, with its times in seconds since 1970.
`count` is how many programs it found and `to_look_at` how many of them, and of the computers, need a look: the section says both as printed and counts neither again.
`computers` names each computer, with `error` when it did not answer; `groups` gives the order the programs are drawn in, and `programs` the programs themselves.
A program with `problems` is one to look at, and one with `last_seen` is shown as its computer last had it, because that computer did not answer.
`kept_job` is the id of the Kept running job the program is (`docs/leftover-programs.md`, "Kept running").
`running` says whether a program runs now, or null where the list cannot tell, and `kind` what starts it: `scheduled`, `always` or `event`; a program without them has no state on the phone.
The list keeps secrets out of what it prints: the app shows its words as they are.

## The section

`ProgramsTab` (`src/renderer/src/settings/ProgramsTab.tsx`) draws the total, what there is to look at first, then each computer's other programs, so a program stands in one place and the numbers beside the computers leave out those above.
A row opens in place to show what the program is for, its project, what runs, its last and next run, its last result, its log, and how to stop or remove it, as words to read or copy.
Show in Automation opens the row of its Kept running job, where Check and Remove are.
The filter keeps the programs that hold every word typed, in their name, purpose, project, schedule, command or computer.

A read that fails - the list stops with an error, prints anything else, or passes a limit - leaves the last reading up, says when the read failed and how old the reading is.
The programs on a computer that did not answer are marked by a grey dot and the time they were last seen.

The rows are one Tab stop after Refresh: the arrows, Home and End move through them, and Enter or Space opens one (`docs/keyboard.md`).
A Mac that controls the first mate's computer reads that computer's list (`inf:programs:list`, reach views).
The iPhone and iPad have the section in their own layout, read only (`docs/ios.md`, "Settings → Programs"); `programsWords.ts` words both, so a program has the same reason, times and place in either.
Android has no such section.
