# The old and new wording section

`scripts/wording-change.mjs` writes the story section a reworded rule carries on its plan card and merge card (`docs/testing.md`, "Capturing pictures of a change").
Repo rule: this is how this repository's changes are shown, and no app behavior reads it.

The body file holds the app's wording figure for each passage,
as the app draws it (`docs/card-authoring.md`,
"Old and new wording"):
removed words struck through on `--danger-dim` and added words on `--ok-dim`.
The pull request lines are a diff block.
The marks come from `git diff --word-diff=porcelain` and each side's words, spaces and line breaks from the same diff's own lines, never typed by hand (`tests/wording-change.test.ts`).

The story check takes the section whatever the change's size:

- A pull request line past 1,000 characters is broken between words, and a block past 20 lines says how many more the file diff holds.
- The section takes at most 45,000 of the 60,000 characters a story may hold, which leaves 15,000 for the story's own words.
- A change too large for that loses the middle of its long unchanged stretches first, then the passages past the ones that fit, and the section says so.
