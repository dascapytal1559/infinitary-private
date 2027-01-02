import { saidLine } from "@shared/i18n/said";
import { passedOnSaid } from "@shared/threadLines";
import { redactObserveText } from "../observe/redact";
import type { CardService } from "./cardService";
import type { SteerSource } from "./crewRuntime";
import { crewmateAnsweredCards } from "./modelSwitchThreads";

/** What a first mate steer names of the captain's messages, as its record keeps it. */
export function namedMessages(source: {
  asks?: readonly string[];
  gone?: number;
  gist?: string;
}): Pick<SteerSource, "named"> {
  if (!source.asks?.length) return {};
  const gist = source.gist?.trim() && redactObserveText(source.gist.trim());
  return {
    named: {
      asks: source.asks,
      ...(source.gone ? { gone: source.gone } : {}),
      ...(gist ? { gist } : {}),
    },
  };
}

/**
 * The first mate passed on `count` of the captain's messages to a task's
 * crewmate (docs/card-threads.md, "A message passed on"): one host line in
 * the thread of each of the task's open cards whose replies that crewmate
 * answers. Called once the steer's row committed, so a refused steer writes
 * none, and a line that cannot be written never fails a recorded steer.
 */
export function writePassedOnLines(
  cards: Pick<CardService, "values" | "addMessage">,
  taskId: string,
  count: number,
  gist: string | undefined,
): void {
  if (count === 0) return;
  const line = saidLine(passedOnSaid(count, gist));
  try {
    for (const id of crewmateAnsweredCards(cards, taskId))
      cards.addMessage(id, "host", line.text, undefined, undefined, undefined, false, {
        said: line.said,
      });
  } catch (caught) {
    console.warn("[crew] passed-on line failed:", caught);
  }
}
