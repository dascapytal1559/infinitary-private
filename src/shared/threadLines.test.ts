import { describe, expect, it } from "vitest";
import type { CardMessage, RevisionTarget } from "./cards.ts";
import { said, saidPart } from "./i18n/said.ts";
import { hostLineWords, regionLinkSaid, revisionLineParts } from "./threadLines.ts";

/**
 * The captain, on a card thread's revision line: "lets simplify this message". Its places were
 * named in a sentence, again in a row of links, and its removals on a third line.
 */

const region = (id: number, which: "title" | "whole" | "preview" | "buttons"): RevisionTarget => ({
  id,
  label: "",
  region: which,
  said: regionLinkSaid(which),
});
const heading = (id: number, label: string): RevisionTarget => ({ id, label, region: "body" });
const unheaded = (id: number, number: number): RevisionTarget => ({
  id,
  label: `Change ${number}`,
  region: "body",
  said: said("cardRevisionLinkChange", { number }),
});

function line(
  targets: RevisionTarget[],
  removed = 0,
  fact: CardMessage["said"] = said("cardRevisionLineChanged", { parts: "" }),
): Pick<CardMessage, "text" | "said" | "revision"> {
  return {
    text: "Changed the card",
    said: fact,
    revision: {
      lifecycleId: "l1",
      offerId: "o2",
      previousOfferId: "o1",
      released: true,
      targets,
      removed,
    },
  };
}

describe("a revision's line", () => {
  it("names three places, counts the rest, and ends with what was removed", () => {
    const targets = [
      region(0, "title"),
      unheaded(1, 1),
      heading(2, "Cost"),
      heading(3, "Risk"),
      region(4, "buttons"),
    ];
    expect(hostLineWords(line(targets, 1))).toBe(
      "Changed the title, the choices, the text and 2 more\u20031 part removed",
    );
    expect(
      revisionLineParts(line(targets), true)?.flatMap((part) =>
        part.kind === "place" ? [[part.text, part.target?.id]] : [],
      ),
    ).toEqual([
      ["the title", 0],
      ["the choices", 4],
      ["the text", 1],
      ["“Cost”", 2],
      ["“Risk”", 3],
    ]);
  });

  it("keeps saying a decision still asks the same", () => {
    const quiet = said("cardRevisionLineQuiet", { parts: saidPart("cardRevisionLineText") });
    expect(hostLineWords(line([heading(1, "Checked")], 0, quiet))).toBe(
      "Changed “Checked”; the question and its choices are unchanged",
    );
  });

  it("tells a repeated heading and a second unheaded place apart", () => {
    const again = {
      ...heading(2, "Checked 2"),
      said: said("cardRevisionLinkNumbered", { name: "Checked", number: 2 }),
    };
    expect(hostLineWords(line([again, unheaded(3, 1), unheaded(4, 2)]))).toBe(
      "Changed the text, “Checked 2” and text 2",
    );
  });

  it("says the card changed when nothing in it has a place", () => {
    expect(hostLineWords(line([], 2))).toBe("Changed the card\u20032 parts removed");
  });
});
