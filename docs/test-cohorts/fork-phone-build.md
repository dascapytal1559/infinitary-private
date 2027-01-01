# The budget of the phone build's scratch folder test

This row belongs to the table of budgets in `docs/test-cohorts.md`.

| File | Depends on | Budget |
| --- | --- | --- |
| `tests/fork-phone-build.test.ts` | `scripts/phone-build.ts` in a Node process of its own per case, in a project of links and an empty git repository, with stand-in Xcode tools; three cases stop it, while its Xcode builds, while its bundle is checked and while its build is kept | 5 s default (Linux 0.6 s for the three cases that came first; Mac slowest case 0.9 s, fastest of ten runs) |
