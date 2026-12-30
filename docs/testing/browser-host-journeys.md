# The journeys that bundle the browser host

`tests/e2e/browserHostBundle.ts` builds the task browsers and their host into one file for the journeys that load them inside Electron.
It names those modules in text no rule of `docs/testing.md`, "Journeys on the pull request", reads as an import.
So the builder declares the bundle's browser, host and process-table modules as its `@journey-area`s, and rule 13 requests every journey that imports it for a change to one of them.
What the whole app shares, such as `src/core/hostEnv.ts`, `src/core/paths.ts` and `src/shared/`, is in the bundle and not declared.
`tests/browser-host-bundle.test.ts` holds the declaration to the built bundle, and `tests/affected-journeys.test.ts` the request.
