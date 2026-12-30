import type { Card } from "@shared/cards";
import * as m from "@shared/i18n/messages.generated";
import { IN_BROWSER_ATTRIBUTE } from "@shared/platform";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inShown, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * A default too long for a phone's line breaks its own words and stays inside
 * the card. In this fork Chat stands inside the card's reply field (FORK.md,
 * "Send inside the card's reply field"), so the default has the line to itself.
 */

const TITLE = "Choose what happens to the older sign-in page";
const LABEL = "Keep the older sign-in page until the spring release";
const PHONE = { width: 393, height: 852 };

test("a long default without a menu stays inside a phone's card, with Chat in the reply field", async () => {
  const home = subscribed(await seededHome({ title: TITLE, label: LABEL }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:cards:seen-update", { ok: true });
  await openSize();
  await openWindow(bridge);
  await bodyDrawn(TITLE);
  document.documentElement.setAttribute(IN_BROWSER_ATTRIBUTE, "");
  await page.viewport(PHONE.width, PHONE.height);
  await expect
    .element(page.getByRole("tab", { name: m.phoneTabHome(), exact: true }))
    .toBeVisible();
  bridge.push("inf:cards", home["inf:cards:list"] as Card[]);
  await document.fonts.ready;
  await stageAtRest();

  const footer = inShown("[data-card-actions]");
  const kept = inShown("[data-card-action-default]");
  const chat = inShown("[data-card-chat]");
  const [row, choice] = [footer, kept].map((part) => part.getBoundingClientRect()) as [
    DOMRect,
    DOMRect,
  ];
  const { paddingLeft, paddingRight } = getComputedStyle(footer);
  expect(kept.textContent).toContain(LABEL);
  expect(footer.contains(chat), "Chat stands in the reply field").toBe(false);
  expect(choice.right).toBeLessThanOrEqual(row.right - Number.parseFloat(paddingRight) + 1);
  expect(choice.left).toBeGreaterThanOrEqual(row.left + Number.parseFloat(paddingLeft) - 1);
  expect(kept.scrollWidth, "the label stays inside its button").toBeLessThanOrEqual(
    kept.clientWidth,
  );
});
