# Compressed conversations

A day after a task closes, `crewmates/<taskId>/sessions/<name>.jsonl` becomes `<name>.jsonl.zst` beside where it was (`docs/task-retention.md`, "Closed conversations, compressed").
It holds the same bytes, and nothing names the files that are compressed.

A build that reads the form writes a file back as it was whenever a closed task's conversations are listed, so nothing is migrated and either form may stand at any time.

## Older versions wait

A build from before the form would show no conversation for a task whose files stand only compressed.
It could also settle a deletion of words from outside, or remove a crew status report, without seeing what a compressed file says of it.
So it opens the record only once every conversation is plain again.

The format marker says so (`docs/saved-data-compatibility.md`).
It gets a third key, `"conversations": "compressed"`, and every earlier build refuses a key it does not know.
It is a key and not revision 2, so the next revision stays upstream's to define.

The hourly pass adds the key when it finds the first conversation due, and compresses none until the next pass (`keepOlderBuildsOut` in `src/core/tasks/closedConversations.ts`).
A move of the record and a standby copy send the marker before any task's files, so neither holds a compressed conversation without the key.
An update that goes back to the old app by itself does so within 3 minutes of its start, before anything is compressed.
The record copies kept to go back to get the key first, so putting one back still keeps the older app out (`keptRecords` in `src/core/update/forkRecordCopy.ts`).

## Going back to an older version

Quit Infinitary, its background copy included, and put back the older app and any kept record copy.
Then run this from a checkout that has the command, with room on the disk for the plain files, before the older app opens:

```sh
node scripts/unpack-conversations.ts
```

`--user-data <dir>` names another data folder.
It writes each file back, and compares what the disk then holds before the compressed one goes.
It names any it could not write back, a link and a task's folder it cannot list included (`tests/unpack-conversations.test.ts`).
Only once every conversation is plain does it take the key away and end with exit code 0.
Otherwise it ends with exit code 1, older builds stay out, and it can be run again; so it does when it cannot list the data folder or its tasks.
A build that reads the form compresses them again once they have stood plain for a day.

A record that moved to another computer is written back there.
A standby copy gets the marker before the conversations, so an older version takes over from one only after a check.
Wait until the copy is up to date, run the command there on `standby/copy/` in the work folder, and see it end with exit code 0.

Without a checkout, `zstd -d --long=27 --rm <file>` writes one file back; the key stays until the command has seen them all.
