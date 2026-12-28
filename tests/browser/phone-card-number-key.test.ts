import { beforeAll, expect, test, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";

/**
 * Intent (INF-1282, from INF-1088's finding): on an iPhone or iPad with a hardware keyboard, one press of a number key
 * on a card's question counts once, and Enter still works. The app hands each of these keys to the card's page, and
 * WebKit can deliver the same press to the page as well: a number's second copy cleared the answer, and Enter's acted
 * on the next question. The phone's own card page (`cardHost.ts`) mounts
 * the body as the iPhone starts it, and each press here is both copies: the app's through `phoneCard.questionKey`, and
 * the browser's own.
 */

const FRAME = { title: "Card body" };

const BODY = `
  <fieldset><legend>Which day do we sail?</legend>
    <label><input type="radio" name="day" value="saturday" required> Saturday</label>
    <label><input type="radio" name="day" value="sunday" required> Sunday</label></fieldset>
  <fieldset><legend>What do we bring?</legend>
    <label><input type="checkbox" name="bring" value="charts"> Charts</label>
    <label><input type="checkbox" name="bring" value="radio"> Radio</label></fieldset>
  <label for="berth">Which berth?</label><input id="berth" name="berth">`;

/** One press of a hardware key as the page meets it: the app's copy, then the browser's own. */
async function press(key: string) {
  window.phoneCard.questionKey(key, false);
  await userEvent.keyboard(key === "Enter" ? "{Enter}" : key);
}

const focused = () =>
  commands.evaluateInFrame(
    FRAME,
    (() => (document.activeElement as HTMLInputElement | null)?.name).toString(),
  );

/** Steps to the question `name` from the keyboard, as ⌘J does. */
async function goTo(name: string) {
  await expect
    .poll(async () => {
      await window.phoneCard.question({ step: 1, unpicked: false, keyboard: true });
      return focused();
    })
    .toBe(name);
}

/** What a choice pressed now would send for the question `name`. */
const values = async (name: string) =>
  (await window.phoneCard.collect()).answers.find((answer) => answer.name === name)?.values;

// The page draws one body in its life, as the phone loads a new page for each, so the tests share one drawing.
beforeAll(async () => {
  let drawn = false;
  window.webkit = {
    messageHandlers: {
      cardHost: {
        postMessage: async (message) => {
          if ((message as { type: string }).type === "drawn") drawn = true;
          return null;
        },
      },
    },
  };
  await import("../../ios/Infinitary/CardRuntime/cardHost");
  await window.phoneCard.mount({
    body: BODY,
    theme: "light",
    fill: [],
    readOnly: false,
    actions: ["a"],
    width: "regular",
    handsKeys: true,
  });
  await vi.waitFor(() => expect(drawn).toBe(true));
});

test("one press of a number key picks a single-choice option, a second clears it, and Enter picks and goes on one question", async () => {
  await goTo("day");
  await press("1");
  expect(await values("day")).toEqual(["saturday"]);
  await press("1");
  expect(await values("day")).toEqual([]);

  await press("Enter");
  expect(await values("day")).toEqual(["saturday"]);
  expect(await focused()).toBe("bring");
});

test("one press of a number key ticks a multiple-choice box, and a second unticks it", async () => {
  await goTo("bring");
  await press("1");
  await press("2");
  expect(await values("bring")).toEqual(["charts", "radio"]);
  await press("1");
  expect(await values("bring")).toEqual(["radio"]);
});

test("number keys typed in a card's text field each type once", async () => {
  await goTo("berth");
  await userEvent.keyboard("a");
  await press("1");
  await press("2");
  expect(await values("berth")).toEqual(["a12"]);
});
