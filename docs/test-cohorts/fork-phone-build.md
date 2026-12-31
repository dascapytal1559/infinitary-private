# The budget of the phone build's scratch folder test

This row belongs to the table of budgets in `docs/test-cohorts.md`.

| File | Depends on | Budget |
| --- | --- | --- |
| `tests/fork-phone-build.test.ts` | `scripts/phone-build.ts` in a Node process of its own per case, in a project of links and an empty git repository, with stand-in Xcode tools; one case stops it while its Xcode builds | 5 s default (Linux 0.6 s for all three cases; Mac slowest case 0.7 s) |
