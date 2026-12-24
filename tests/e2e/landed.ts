import { expect, type FrameLocator, type Locator, type Page } from "@playwright/test";
import { LANDED_CARD_ID } from "../../src/core/orchestrator/landedCard";
import { MERGE_LINE_MARK } from "../../src/core/orchestrator/settleWords";
import { SETTLE_FACT_VALUE_CLASS, type SettleFact } from "../../src/shared/cards";
import type { RiskDimension } from "../../src/shared/risk";
import { cardBody } from "./frames";
import { clickInBody, shownCard } from "./stack";

/** The Landed card as the stack lists it, and one change's line on it. */
export type LandedLine = {
  /** The Landed card's entry in the stack's own list, as the views read it. */
  readonly listed: { id: string; title: string; actions: unknown[] };
  readonly card: Locator;
  readonly frame: FrameLocator;
  /** Every change's line on the card. */
  readonly lines: Locator;
  /** This change's line. */
  readonly entry: Locator;
  /** The line's own summary, never one inside the story it opens. */
  readonly opener: Locator;
  /** Presses the line, which opens the change's story in place. */
  readonly open: () => Promise<void>;
  /** The story's merged line. */
  readonly mergeLine: Locator;
  readonly radar: Locator;
  readonly dot: (dimension: RiskDimension) => Locator;
  /** A fact's value in the line's own fact strip. */
  readonly fact: (fact: SettleFact) => Locator;
};

/**
 * A change that merged on its own, read where this fork shows it: a line on
 * the one Landed card, which opens on the change's story, radar and facts,
 * never a card of its own (docs/card-authoring.md, "The Landed card";
 * FORK.md, "Merged changes on one card"). Waits for the card to be listed;
 * its title counts its lines, so it is read from the list, never typed.
 */
export async function landedLine(page: Page, title: string): Promise<LandedLine> {
  const listed = async () =>
    (await page.evaluate(() => window.infinitary.cards.list())).find(
      (card) => card.id === LANDED_CARD_ID,
    );
  await expect.poll(async () => (await listed())?.title, { timeout: 30_000 }).toBeTruthy();
  const entry = await listed();
  if (!entry) throw new Error("The Landed card left the stack.");
  const frame = cardBody(page, entry.title);
  const lines = frame.locator("[data-landed-line]");
  const line = lines.filter({ hasText: title });
  const opener = line.locator(":scope > details > summary");
  return {
    listed: entry,
    card: shownCard(page, entry.title),
    frame,
    lines,
    entry: line,
    opener,
    open: async () => {
      await expect(opener).toContainText(title);
      await clickInBody(opener);
    },
    mergeLine: line.locator(`[${MERGE_LINE_MARK}]`),
    radar: line.locator("[data-landed-radar]"),
    dot: (dimension) => line.locator(`[data-landed-radar] [data-risk-dot="${dimension}"]`),
    fact: (fact) =>
      line.locator(`[data-landed-facts] [data-fact="${fact}"] .${SETTLE_FACT_VALUE_CLASS}`),
  };
}
