import { expect } from "vitest";
import { userEvent } from "vitest/browser";
import { SHOWN_ENTRY } from "./stack";

/** Opens the shown card's `count` revision lines, each folded to one line with its links inside. */
export async function openRevisions(count: number): Promise<void> {
  const folds = () => [
    ...document.querySelectorAll<HTMLElement>(`${SHOWN_ENTRY} [data-revision-more]`),
  ];
  await expect.poll(() => folds().length).toBe(count);
  for (const fold of folds()) await userEvent.click(fold);
}
