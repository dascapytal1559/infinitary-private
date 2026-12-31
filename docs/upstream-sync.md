# Upstream sync runbook

This runbook governs merging `upstream/main` into `infinitary-fork`'s local `main`.
It keeps every departure listed in `FORK.md` and accepts upstream everywhere else.
Nothing in a sync pushes to `upstream` or installs `/Applications/Infinitary.app`: the captain's go-live (`fork/go-live.sh` or Settings → Version → Build main and Restart) installs builds.

## When it runs

1. Every goodnight run (the captain's Goodnight runbook,
   part 1) first starts the nightly iPhone check,
   a task of its own,
   and requests the night's sweep of `main` (`FORK.md`,
   "Where the goodnight checks run"),
   then runs this sync before the review read.
2. A daytime sync runs on a task branch when the captain asks, using the lighter day checks in `FORK.md`, "Checks by day".

## Steps

1. Confirm a clean working copy on a fresh task branch off local `main`, after `git fetch origin` and `git merge-base --is-ancestor origin/main main`.
   A failure means `origin`'s `main` holds a commit the local `main` lacks: stop and report, since a merge landed on the older `main` would split the two.
   If `main` moves before the sync lands, bring it in with `git merge`, never `git rebase`, which drops the merge.
2. Fetch upstream's `main` and release tags without pulling upstream's feature branches: `git fetch upstream +refs/heads/main:refs/remotes/upstream/main --tags`.
   Fetching tags ensures `go-live.sh` and `release-phone.sh` stamp the newest upstream stable tag.
3. Count new commits with `git rev-list --count HEAD..upstream/main`.
   If the count is 0, report that `main` is already up to date and move straight to checks (or close a daytime sync).
4. Preview conflicts and overlaps read-only before editing: run `git merge-tree --write-tree --name-only HEAD upstream/main`, read `git log --no-merges --oneline $(git merge-base HEAD upstream/main)..upstream/main`, and compare every upstream commit against every row of `FORK.md`, including non-conflicting commits that may build an upstream version of a fork departure or fix an issue a departure waits on.
5. Classify every conflict and overlap under "Conflict rules" below.
   If any item needs a captain decision, put all such items on one decision card, showing both sides, what each keeps and loses, and your recommended pick.
   When the sync can keep both sides, keep both and put that card up after the sync has merged; otherwise pause before committing.
6. Merge with history preserved: `git merge --no-ff --no-commit upstream/main`.
   Never squash or cherry-pick upstream commits, so future syncs advance the merge base cleanly.
7. Resolve conflicts per the rules below and any captain choices.
8. If `pnpm-lock.yaml` or `patches/` changed, run `pnpm install --frozen-lockfile`.
   Two fork scripts copy upstream's release steps, so no conflict shows when those change: carry a change in `package.json`'s `package:mac` or the Build and packaging steps of `.github/workflows/release.yml` to `fork/go-live.sh`, and one in `scripts/release-phone.sh` to `fork/release-phone.sh`.
9. Delete every message key upstream deleted, in every catalog language, since keeping both sides' keys brings it back.
   Before the merge is committed, this prints each one still in the English catalog:

   ```bash
   keys() { git grep -hoE '^  "[^"]+"' "$@" -- src/shared/i18n/messages/en | sort -u; }
   comm -12 <(comm -23 <(keys "$(git merge-base HEAD upstream/main)") <(keys upstream/main)) <(keys)
   ```

10. Regenerate every derived file whose source changed (never hand-merge `*.generated.*`, `docs/contract.json`, `Localizable.strings`, `strings.xml` or `PhoneWords.generated.json`): `pnpm generate:messages`, `node scripts/generate-messages.ts --compiled`, `pnpm generate:contract`, `node scripts/generate-phone-theme.ts`, `node scripts/generate-phone-scene.ts`, `node scripts/generate-phone-conversation.ts`, `node scripts/generate-phone-cards.ts`, `node scripts/generate-phone-settings.ts`, `node scripts/generate-runbook-fallback.ts`, `node scripts/generate-card-sections.ts`, `node scripts/generate-runbook-parts.ts`, `node scripts/generate-validation-shape.ts`, `node scripts/generate-project-file-schemas.ts`, `pnpm generate:personal-env`, `node scripts/docs-site-keyboard.ts`, and `node scripts/reflow-docs.ts --write`.
11. Update `FORK.md` per "Keeping FORK.md up to date" below.
12. Commit the merge as `chore(fork): sync with upstream main (<short-sha>, <N> commits)`, listing kept departures, resolved overlaps and any captain decisions in the body.
13. Run `fork/ledger.sh`, which prints each fork commit with no row id and each changed file no row names, and nothing when all are accounted for.
    For each line, name the row, add one, or put upstream's text back; a commit already on `main` gets its row id in `fork/commit-features.tsv`.
    Commit the fixes and run it again, since it reads commits alone, until it prints nothing at the commit the sync will merge.
14. List the workflows the sync adds: `git diff --no-renames --name-only --diff-filter=A <sync commit>^1 <sync commit> -- .github/workflows`, which also lists a renamed file, since GitHub reads a new name as a new workflow.
    Keep each one that starts itself, by any trigger besides `workflow_call`, for "Workflows a sync adds" below.
15. Run the checks under "Checks", then deliver through the local-only merge card and report.
    Request `verify.yml` only at a commit where `fork/ledger.sh` prints nothing and a `ci.yml` run's code checks and build have passed, since the whole request runs both again.
    At goodnight that run is the `mac_tests` request, made first: `verify.yml` waits for its `Manual request · Code checks (Linux)` and `Manual request · Build (Linux)` jobs, never for its Mac job.
    A commit added after a passing whole run needs all three again at that commit.

## Workflows a sync adds

The repository `origin` names is public, and only the workflows the fork chose run there (`FORK.md`, "The phone lines", "The sign-in").
GitHub turns a workflow on the first time its file reaches a repository,
and `main` reaches `origin` within a few minutes of each local merge (`FORK.md`,
"Building on the Mac mini"),
so a new upstream workflow would otherwise run on its next push,
schedule or event.
A workflow whose only trigger is `workflow_call` runs only when a workflow that is on calls it, so it stays as GitHub leaves it.

When step 14 kept any, the sync's change story carries one `afterMerge` step for a crewmate in this project that, once `origin`'s `main` holds the sync commit:

1. Turns each off: `infinitary-forge-axi write --method PUT --path /repos/<owner>/<repo>/actions/workflows/<file name>/disable`, which sends it or asks the captain on the app's write card.
2. Cancels each of its runs still queued or in progress: `infinitary-forge-axi read --path "/repos/<owner>/<repo>/actions/workflows/<file name>/runs?status=in_progress"` (and `status=queued`), then `infinitary-forge-axi write --method POST --path /repos/<owner>/<repo>/actions/runs/<run id>/cancel`.
3. Reads `/repos/<owner>/<repo>/actions/workflows/<file name>` and confirms each `state` reads `disabled_manually`.

## Conflict rules

Resolve on your own when one side is clearly right:

- **Fork departure untouched by upstream**: keep the fork's departure per `FORK.md` and take upstream's surrounding changes.
- **Upstream refactor or fix touching a fork file**: take upstream's refactor or fix and re-apply the fork's departure cleanly on top.
- **Duplicate fix**: when both sides fixed the same defect the same way, take upstream's version and move any departure row that no longer differs to `FORK.md`'s "Superseded by upstream" table.
- **The Tasks panel** (`src/panels/now`): this fork stopped carrying changes to it, so take upstream's side.
  Keep only the refusal that stops a held or put-off step being moved (`boardMoves.ts` and `boardMoves.test.ts`),
  the Start a put-off step's row leaves out,
  which the iPhone and iPad lists leave out too (`rowStartOf` in `rows.ts` and its case in `rows.test.ts`),
  and the In backlog word `boardTiles.test.ts` expects.
- **Database migration slot collisions** (`src/core/storage/migrations.ts` and `src/core/storage/knowledgeStore.ts`): never move or renumber a migration already applied to the captain's live database (`firstmate.db` slot 175 for `project_icons`, slot 182 for `schedules.start_task` and slot 183 for the unread `cards.waits_for_json`).
  The knowledge store takes no fork number:
  its `direction_words` and `direction_model` tables are made outside `MIGRATIONS`,
  and a collection the fork saved at its old schema 7 moves back to upstream's numbers on open (`docs/saved-data-compatibility.md`,
  "The knowledge collection").
  `firstmate.db`'s `computer_readings` takes none either: `openDatabase` makes it after the migrations (`createComputerReadingsTable`).
  Nor do `cards.priority_card`, `cards.model_id` and `cards.thread_read_through`: `openDatabase` adds them after the migrations (`addForkCardColumns`).
  Keep each fork migration at its existing slot, append upstream's new migrations after it in upstream's order, and backfill any column whose data previously lived in a fork field.
- **Published view versions** (`src/shared/sql.ts`): the fork's `v_computer_readings_v1` is an additive view, so `SQL_VIEWS_MINOR` is upstream's minor plus one; when upstream raises its minor, set the fork's to upstream's new minor plus one and add the fork's line after upstream's in `docs/ui-plugins.md`'s version list.
- **Generated files, catalogs and docs**: resolve hand-edited sources keeping both sides' keys across every catalog language (`docs/i18n.md`), except those upstream deleted (step 9), then run the generators.
- **Pinned script hashes**: a frame script both sides changed matches neither side's hash, and a stale one blocks every card's body.
  Compute it anew from the merged text (`FRAME_BRIDGE_SHA256` in `src/shared/plugins/frameScript.ts` and `FRAME_VOTE_AUTHOR_SHA256` in `frameVoteScript.ts`).
- **The language ledger** (`scripts/languageSites.json`): each entry covers one occurrence, so merge how often a screen lists a finding, never a set of its findings.

Bring to the captain on one decision card only when:

- Upstream built its own version of a feature listed in `FORK.md` or resolved an upstream issue a departure waits on; or
- A conflict has two competing product or design directions with no clearly right side.

## Keeping FORK.md up to date

Settings → Features parses both tables in `FORK.md` directly (`src/shared/forkFeatures.ts`).
After every sync:

- Move each row that upstream's own implementation or a duplicate fix replaced to the "Superseded by upstream" table, saying what the fork's version did and what upstream built, and remove any retired fork-only setting from `FORK_SETTINGS`.
  Where upstream built only part of a departure, record that part there and keep the rest as a departure row.
  Settings → Features keeps these rows greyed out after every area, as a record of how far the fork and upstream overlap.
- Update file paths, behavior summaries or migration slots on rows whose implementation moved.
- Keep `AGENTS.md` under its 1,500-word ceiling and list every `docs/` page in `docs/README.md`.

## Checks

- **Every sync** (`FORK.md`, "Checks by day"): run the checks named there, plus the unit and browser tests covering resolved conflicts and touched fork departures.
  The next night's sweep runs the whole suite and every journey on the synced `main`.
- **At goodnight** (Goodnight runbook,
  part 1;
  `FORK.md`,
  "Where the goodnight checks run"):
  before merging to `main`,
  push a `tmp/` branch at `<sync commit>` to `origin`,
  request `verify.yml` with `linux_only`,
  `ref` set to the commit,
  the task and a reason,
  request `ci.yml` on that branch with `mac_tests`,
  whose `Unit tests (Mac)` runs the Mac-only tests on GitHub's Mac,
  and wait for both to pass;
  a red run keeps the sync out of `main`.
  The sync merges on those two passes,
  and on the local phone checks below when it touches phone inputs,
  and a sync that is waiting or red holds no other task's merge.
  The nightly iPhone check and its TestFlight build are a task of their own,
  which Goodnight starts on `origin`'s `main` before this sync,
  or a 3:30 AM Melbourne start does when Goodnight has not (`FORK.md`,
  "Where the goodnight checks run");
  the sync neither starts that check nor waits for it,
  and the next night's checks what the sync brings to the phone.
  Add one review read of the day's merges and every upstream commit touching a fork feature;
  file a ready-to-start fix task for each failure.
- **A sync that touches phone inputs,
  by day or at goodnight**:
  before merging to `main`,
  run `fork/release-phone.sh --check --ref <sync commit>`.
  Also run `fork/check-phone-branch.sh` in a clean checkout of `<sync commit>` and stop on failure,
  since neither an app build nor the archive compiles the iPhone tests,
  and one upstream test that no longer compiles here stops every part of the iPhone check.
  A daytime sync also pushes a `tmp/` branch at `<sync commit>` to `origin`,
  requests `phone.yml` with `device` `iphone`,
  `affected: true` and `base` set to the pre-sync `main`,
  waits for it to pass and stops on failure,
  then deletes the `tmp/` branch.

## What the report names

1. Range merged (`<old-base>..<upstream-head>`), commit count and any new stable tag fetched.
2. Fork departures kept untouched, departures adapted onto upstream refactors and departures moved to "Superseded by upstream" or changed by captain choice.
3. Database migration slots preserved and any data backfills added.
4. Exact checks run and outcomes, with the commit, the ledger reading and the `ci.yml` run before each `verify.yml` request, plus any fix tasks filed during a goodnight run.
5. Each workflow the sync adds that starts itself, and the `afterMerge` step that turns it off on `origin`.
6. Confirmation that nothing was installed or pushed to upstream.
