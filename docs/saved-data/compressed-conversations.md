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
It adds the key again to a record that has a compressed conversation and lost it.
A list of the record made for a move or a full standby copy fails where a compressed conversation has no key listed before it,
or the marker cannot be looked at (`recordEntries` in `src/core/homeMove/record.ts`).
An update that goes back to the old app by itself does so within 3 minutes of its start, before anything is compressed.
The record copies kept to go back to get the key first, so putting one back still keeps the older app out (`keptRecords` in `src/core/update/forkRecordCopy.ts`).
While one of them cannot get it, nothing is compressed, and the next hourly pass tries again.

An older version may take over from a standby copy at any moment, so the home keeps the copy safe for one in both directions (`CopyMarker` in `src/core/standby/copyMarker.ts`).
The key reaches a copy before its first compressed conversation does.
A marker without the key reaches a copy that had it only in a full copy, which is put in place at once with every conversation as it stands.
A copy that comes back in reach may have been restored on its own computer meanwhile,
so the home no longer counts the key or any compressed conversation as there,
and sends each again where it next changes.

## Going back to an older version

Quit Infinitary, its background copy included, and put back the older app and any kept record copy.
Then run this from a checkout that has the command and its packages installed, with room on the disk for the plain files, before the older app opens:

```sh
node scripts/unpack-conversations.ts
```

`--user-data <dir>` names another data folder.
It changes nothing while Infinitary or its background work runs on the folder, and holds their locks until it ends, so neither starts meanwhile.
Nor does it where a lock does not say whether they run, or where the data folder or its `crewmates` or `work` folder is a link: it names the lock or the folder.
It writes each file back, and compares what the disk then holds before the compressed one goes.
It names any it could not write back (`tests/unpack-conversations.test.ts`): a link, a file whose plain name a folder or a link has, and a task's folder it cannot list are among them.
Where both forms of a conversation stand, the one that holds every word of the other stays, as the plain file, so the record can move or be copied at once.
Where each has words of its own, both stay and it names the conversation.
Only once a second look finds every conversation plain does it take the key away and end with exit code 0.
Otherwise it ends with exit code 1, older builds stay out, and it can be run again; so it does when it cannot list the data folder or its tasks.
A build that reads the form compresses them again once they have stood plain for a day.

A record that moved to another computer is written back there.
A standby copy with the key keeps an older version from taking over until the command has run on it too.
Quit Infinitary and its background work on that computer, run the command there on `standby/copy/` in the work folder, by that path and not through a link, and see it end with exit code 0.
It refuses a copy whose last change was cut short, since the app finishes that change at its next start: open the version that kept the copy once, quit it, and run the command again.

Without a checkout, `zstd -d --long=27 --rm <file>` writes one file back; the key stays until the command has seen them all.
