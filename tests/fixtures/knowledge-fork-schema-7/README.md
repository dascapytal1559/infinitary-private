# A knowledge collection an earlier fork build saved

`directions.sql` is the `sqlite3 .dump` of the four direction tables of a `knowledge.db` that the fork's build before this change wrote through `KnowledgeService`, at knowledge schema 7, when each revision kept its title and the captain's words in columns of its own.
It holds a titled rule with a table body revised once with its words kept, an untitled rule, an untitled rule whose text opens with a `# ` heading, a rule whose words a revision cleared and that names a task it waits on, and a retired rule.

`tests/helpers/forkSchema7Knowledge.ts` rebuilds that collection from it for the tests of the one-time move (`docs/saved-data-compatibility.md`, "The knowledge collection").
