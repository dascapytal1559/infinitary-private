# Compressed conversations

A day after a task closes, `crewmates/<taskId>/sessions/<name>.jsonl` becomes `<name>.jsonl.zst` beside where it was (`docs/task-retention.md`, "Closed conversations, compressed").
It holds the same bytes, and nothing in the database or in any other file says so.

A build that reads the form writes a file back as it was whenever a closed task's conversations are listed, so nothing is migrated and either form may stand at any time.

An older build opens the record and loses nothing.
It shows no conversation for a task whose files stand only compressed, leaves those files alone, and a reopened task starts a new conversation there.
It also removes words from outside on their day as before: it looks at plain files alone, and a file that holds such words is never compressed.
So the saved-data format revision stays as it is: raising it would keep a person who went back to an earlier build out of their whole record for the sake of old conversations.

To give an older build every conversation back, quit Infinitary and run this from a checkout, with room on the disk for the plain files:

```sh
node scripts/unpack-conversations.ts
```

`--user-data <dir>` names another data folder.
It writes each file back as it was and names any it could not, a link and a task's folder it cannot list included (`tests/unpack-conversations.test.ts`).
It ends with exit code 1 then, and when it cannot list the data folder or its tasks, so an exit code of 0 means that every conversation is plain.
Without a checkout, `zstd -d --long=27 --rm <file>` does the same for one file.
