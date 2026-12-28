import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { cardLeave, SHOWN_ENTRY, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

// Follow-up to the Panels row removal checks' race: stageAtRest returns only once a leaving card
// has left, also when it was the last one on the stage, whose layer then goes by another name.

const entries = () =>
  [...document.querySelectorAll<HTMLElement>("[data-stage-entry]")].map(
    (entry) => entry.dataset.stageEntry,
  );

test("The stage is at rest only once the last card has left it", async () => {
  await openSize();
  await openWindow(fakeBridge(freshHome()));
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await expect
    .poll(() => document.querySelector(`${SHOWN_ENTRY} [data-settings-card]`))
    .not.toBeNull();
  await stageAtRest();
  expect(entries(), "Settings is the only card").toEqual(["shown"]);

  // Pressed in the page, not through the browser: no frame passes before the read below, so a slow
  // machine cannot finish the leaving first.
  cardLeave().click();
  await Promise.resolve();
  expect(entries(), "the last card is leaving").toEqual(["outgoing"]);

  await stageAtRest();
  expect(entries(), "the last card has left").toEqual([]);
});
