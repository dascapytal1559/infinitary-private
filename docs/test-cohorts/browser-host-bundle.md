# The budget of the browser host's bundle check

This row belongs to the table of budgets in `docs/test-cohorts.md`.

| File | Depends on | Budget |
| --- | --- | --- |
| `tests/browser-host-bundle.test.ts` | esbuild's own program building the browser host's bundle | 5 s default (0.42 s on a Mac) |
