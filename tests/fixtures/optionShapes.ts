/**
 * Option labels in the shapes card authors write, counted over the saved
 * cards of one captain (INF-1109), with the line a saved answer keeps for
 * each: a mark between the title and its description. The card's frame
 * (card-answer-words.test.ts) and the host's readers of saved markup
 * (cardOptionLine.test.ts) both answer to this one list.
 */
export type OptionShape = { value: string; label: string; says: string };

export const OPTION_SHAPES: readonly OptionShape[] = [
  {
    value: "break-and-small",
    label:
      'Keep the switch<br>\n      <small class="inf-muted">Three forms to try; one more control.</small>',
    says: "Keep the switch · Three forms to try; one more control.",
  },
  {
    // The reported card: its own style sets the <small> on a line, with no break in the markup.
    value: "small-alone",
    label:
      "From the <b>second</b> run, on each release card<small>The team's count and mine.</small>",
    says: "From the second run, on each release card · The team's count and mine.",
  },
  {
    value: "block",
    label: "Move it beside the intake checks<div>One place to read.<p>A move to review.</p></div>",
    says: "Move it beside the intake checks · One place to read. · A move to review.",
  },
  {
    value: "muted-on-the-same-line",
    label: '<b>Notes site</b><span class="inf-mono inf-muted">https://notes.example</span>',
    says: "Notes site · https://notes.example",
  },
  {
    value: "own-dot",
    label: 'Leave it as built <span class="inf-muted">· no change</span>',
    says: "Leave it as built · no change",
  },
  {
    value: "own-brackets",
    label: "Refurbished<br><small>(one year's warranty)</small>",
    says: "Refurbished (one year's warranty)",
  },
  {
    value: "one-line",
    label: "Run <code>pnpm check</code> before <em>every</em> push, <b>not</b> on a timer",
    says: "Run pnpm check before every push, not on a timer",
  },
];
