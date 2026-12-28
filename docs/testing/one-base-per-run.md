# One base for a whole branch check

Each job of a branch check finds the change's base for itself, minutes apart, and a rerun finds it hours or days later (`docs/testing.md`, "A pushed branch").
A branch can be built on commits that a local `main` has and GitHub's does not yet.
When GitHub's `main` gains them mid-run, the commit the branch left `main` at moves forward, and a job that looked again would measure a smaller change.
The jobs that split the reached tests into parts would then disagree about the split,
so some tests would run nowhere.

So a pushed branch's jobs, and a request's that names `branch_check`, all measure from `main` as it was when the run was created.
`main-at-start.py`, beside the `change-base` action, reads two things from GitHub:
the run's `created_at`, which every attempt keeps,
and the record of `main`'s moves (the repository's `activity`).
The first move after that time names the commit `main` moved from; with no such move, it is the commit the checkout fetched.

- A read refused three times,
  ten and then twenty seconds apart,
  fails the step with a `Main's version unread` error,
  since measuring from `main`'s present commit could leave tests unrun without a word.
  Running the failed jobs again finds the same base.
- The parts the code checks count and start take the code checks' own base as the action's `from`, and ask GitHub for neither.
  `reachPart` in `scripts/unit-repeats.ts` still refuses a part whose count differs.
- An `edited_rounds` request hands the base its parts were counted from to each part the same way.
- The steps that read the branch merged onto `main`, Release notes and Languages on main, still take `main`'s current version, as the batch will.
- A pull request's base is its merge commit's first parent, which never moves, so it asks GitHub nothing.

`tests/release-workflows-change-base.test.ts` moves `main` between the count and a part.
