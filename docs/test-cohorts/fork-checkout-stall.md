# The budget of the stalled checkout test

This row belongs to the table of budgets in `docs/test-cohorts.md`.

| File | Depends on | Budget |
| --- | --- | --- |
| `tests/fork-checkout-stall.test.ts` | bash, `timeout` and real git against a loopback `git http-backend` that leaves chosen downloads unanswered | 20 s (Mac fastest 3.7 s, 3 of them the stalled try) |
