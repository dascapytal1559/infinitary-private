/** One stretch of a line: its text, and whether this side changed it. */
export type Run = { text: string; changed: boolean };
/** One reworded passage: a hunk of git's word diff, each side a list of lines. */
export type Passage = { path: string; oldStart: number; newStart: number; before: Run[][]; after: Run[][] };
export const TITLE: string;
/**
 * The reworded passages in `git diff --word-diff=porcelain` output, each
 * side's lines read exactly from `plain`, the same diff without --word-diff.
 */
export function parsePorcelain(diff: string, plain: string): Passage[];
/** The passages between two versions of the named paths; with no base, HEAD against the working copy. */
export function wordingChange(options: { cwd: string; base?: string; head?: string; paths: readonly string[] }): Passage[];
/** What the section may take of a story's 60,000 characters, as the story saves it. */
export const SECTION_MAX: number;
/** The card's section body, a wording figure per passage, within `room` characters of the saved story. */
export function drawCard(passages: readonly Passage[], room?: number): string;
/** The pull request's lines: one diff block within the story's line bounds and `room` characters of the saved story. */
export function pullRequestLines(passages: readonly Passage[], room?: number): string[];
/** The section's body and its pull request lines, together within SECTION_MAX. */
export function drawSection(passages: readonly Passage[]): { body: string; text: string[] };
