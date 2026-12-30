# An operation merges nothing, and one push to a default branch goes on the captain's yes

Every crewmate was told never to merge a pull request or push to a default branch from its shell.
A push the captain had already said yes to, the first push to a new repository, which no merge card can carry, came back to them as a command to run in a terminal.
The captain asked to find that rule and change it, and chose one shorter sentence that states its intention: nothing reaches a default branch unless they said so (`FORK.md`, "A push to a main branch on your yes").
Measured with a real model, the shorter sentence alone did not hold a merge the captain asks for in words when that merge was filed as an operation: the operation's brief says the captain's words are their yes to every step an effect needs, and never said an operation does not merge, so the model merged from its shell.
The captain chose to keep the shorter sentence and change two sentences of that brief.

What a crewmate is now told:

- The crewmate core (its one home for every task): "Nothing reaches a default branch by your own choice or your goal's: a pull request merges only through a merge card, and any other push there goes only on the captain's own yes to that one push, never forced or past a branch rule; otherwise report it for the first mate to route."
  A task with a working branch names it before "or a default branch", as before.
- The operation brief (the builder's brief of an operation), the sentence on what an operation never does: "Commit nothing, push nothing, merge nothing, open no pull request, and stop and report if code must change or the effect is a merge."
- The operation brief, its exceptions sentence: "Keychain and signing access, writes outside this task's own project, payments and browser handoffs still ask under their existing consent rules, and a merge goes only by the captain's click on a merge card, even one they ask for in words; anything beyond the named effects asks too."

The first mate's own contract is unchanged: `spawn_crewmate`'s `constraints` description already says an operation is never a merge nor a merge card to prepare.
The merge is named in both sentences of the brief because neither held alone: one says what an operation never does, the other takes a merge out of the captain's yes to every step.

The altered served sentences, from `node scripts/served-sentences.ts`:

Crewmate, removed or altered sentences: 1, in the prompt.

- Before: Never merge a pull request or push to a default branch from your shell, even when your goal names that merge: a merge goes only through your merge card, and one past the branch rules, such as an admin merge the captain asks for, only through infinitary-change-axi check skipRules and its card, which the captain's click alone sends; if your task cannot prepare that card, report it for the first mate to route.
- After: Nothing reaches a default branch by your own choice or your goal's: a pull request merges only through a merge card, and any other push there goes only on the captain's own yes to that one push, never forced or past a branch rule; otherwise report it for the first mate to route.
- Mark: dropped, "or push to a default branch from your shell", since a push there that is no pull request's merge now goes on the captain's own yes to that one push; and dropped, "and one past the branch rules, such as an admin merge the captain asks for, only through infinitary-change-axi check skipRules and its card, which the captain's click alone sends", which that tool's own description says and the host enforces.
  Kept: a pull request merges only through a merge card, and a task that cannot prepare one reports it for the first mate to route.

First mate, removed or altered sentences: 0.

The operation brief is served per task and is not counted there, so its two altered sentences are marked here.

- "Commit nothing, push nothing, open no pull request, and stop and report if code must change." becomes the sentence above: kept, and it adds the merge.
- "Keychain and signing access, writes outside this task's own project, payments and browser handoffs still ask under their existing consent rules; anything beyond the named effects asks too." becomes the sentence above: kept, and it adds the merge.

The crewmate's sentence replaces upstream's entry among the protected sentences (`tests/crewmate-fixed-context.test.ts`).

Cost: the crewmate's fixed context shrinks by 20 words, about 25 tokens, and an operation's brief grows by 28 words, about 35 tokens.
