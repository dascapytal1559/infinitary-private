import type { CardAction } from "@shared/cards";
import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { draftStandIn, seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inCardBody, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

// Intent: a step to a card's question lights it for a second (docs/keyboard.md, "Moving between
// a card's questions"). A person who steps away and back within that second sees the later light
// for a whole second: the first visit's timer does not end it early.
// Fixture: a first mate card asking two questions, so its footer steps both ways.

const CARD_ID = "card-question-light";
const TITLE = "Choose the survey's harbour and tide";
const ACTIONS: CardAction[] = [{ id: "go", label: "Start the survey", default: true }];
const BODY = `
  <fieldset><legend>Which harbour?</legend>
    <label><input type="radio" name="harbour" value="north"> North Basin</label>
    <label><input type="radio" name="harbour" value="south"> South Basin</label>
  </fieldset>
  <fieldset><legend>Which tide?</legend>
    <label><input type="radio" name="tide" value="high"> High water</label>
    <label><input type="radio" name="tide" value="low"> Low water</label>
  </fieldset>`;

type Held = { run: () => void; live: boolean };
type Frame = Window & { held: Held[] };

test("stepping back to a question within its second lights it for a whole second", async () => {
  const home = subscribed(
    await seededHome({ cardId: CARD_ID, title: TITLE, body: BODY, actions: ACTIONS }),
  );
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  const saved = home["inf:cards:drafts"];
  bridge.answer("inf:cards:draft", draftStandIn(Array.isArray(saved) ? saved : []).change);
  await openSize();
  await openWindow(bridge);
  await bodyDrawn(TITLE);
  await stageAtRest();

  // The frame's one-second timers wait for the test to say their second has passed, so no
  // computer's speed decides whether the later visit comes within the first one's second.
  await inCardBody(TITLE, () => {
    const frame = window as unknown as Frame;
    const set = window.setTimeout.bind(window);
    const clear = window.clearTimeout.bind(window);
    frame.held = [];
    window.setTimeout = ((run: () => void, delay?: number) => {
      if (delay !== 1000) return set(run, delay);
      frame.held.push({ run, live: true });
      return -frame.held.length;
    }) as typeof window.setTimeout;
    window.clearTimeout = ((id?: number) => {
      const held = id !== undefined && id < 0 ? frame.held[-id - 1] : undefined;
      if (held) held.live = false;
      else clear(id);
    }) as typeof window.clearTimeout;
  });
  const lit = () =>
    inCardBody(
      TITLE,
      () => document.querySelector("[data-inf-revision-highlight] legend")?.textContent ?? null,
    );
  // Ends the second of each timer among the first `count` the frame set.
  const secondPassed = (count: number) =>
    inCardBody(
      TITLE,
      (upTo) => {
        for (const held of (window as unknown as Frame).held.slice(0, upTo)) {
          if (!held.live) continue;
          held.live = false;
          held.run();
        }
      },
      count,
    );
  const next = page.getByRole("button", { name: m.uiCardNextQuestion(), exact: true });
  const previous = page.getByRole("button", { name: m.uiCardPreviousQuestion(), exact: true });

  await userEvent.click(next);
  await expect.poll(lit).toBe("Which harbour?");
  const firstVisit = await inCardBody(TITLE, () => (window as unknown as Frame).held.length);
  await userEvent.click(next);
  await expect.poll(lit).toBe("Which tide?");
  await userEvent.click(previous);
  await expect.poll(lit).toBe("Which harbour?");
  await secondPassed(firstVisit);
  expect(await lit()).toBe("Which harbour?");
  await secondPassed(Number.MAX_SAFE_INTEGER);
  expect(await lit()).toBeNull();
});
