One part of a chip that holds a choice: a native select, or a word where there is nothing to choose, between the chip's name and its ×.
The Models board puts each model's reasoning in one (`components/quota/ModelsBoard.prompt.md`); the code is `ChipSegment` in `src/renderer/src/design/core/ChipSegment.tsx`.
```jsx
<ChipSegment><select aria-label="Claude Opus 5.6 reasoning for normal tasks">…</select></ChipSegment>
<ChipSegment><span>None</span></ChipSegment>
```
A 1 px `--line-1` hairline sets it off from the part before it, and it has no border, fill or corner of its own.
The chip's lines are its select's outline, so they take `var(--field-line, var(--line-1))` (readme, "A theme's look").
Its words are mono `--text-xs`: `--fg-1` in a select, `--fg-3` for a word.
A select is as tall as the chip and as wide as the choice it shows, keeps the app's chevron, and takes `--bg-3` under the pointer.
A chip clips what lies outside it, so the select's ring is the inset `--focus-ring-inset`.
The select stays its own Tab stop with its own name, apart from the chip's name and ×.
Only a short choice goes in: an error or an explanation follows the chip, never inside it.
