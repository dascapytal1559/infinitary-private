/**
 * A project's counts as dots in the task marks' colors, waiting on you,
 * working now and idle - the project pill's, and a project summary's (the
 * design skill's ProjectFocus and ProjectSummary). A count is of tasks at
 * every stage, so it draws no stage's shape; waiting on you keeps its ring.
 */
const Dot = ({ color }: { color: string }) => <circle cx="8" cy="8" r="4" fill={color} />;

export const waitingMark = (
  <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true" data-pf-mark="waiting">
    <Dot color="var(--accent)" />
    <circle cx="8" cy="8" r="7" fill="none" stroke="var(--accent)" strokeWidth="2" />
  </svg>
);
export const workingMark = (
  <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true" data-pf-mark="working">
    <Dot color="var(--warn)" />
  </svg>
);
export const idleMark = (
  <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true" data-pf-mark="idle">
    <Dot color="var(--fg-2)" />
  </svg>
);
