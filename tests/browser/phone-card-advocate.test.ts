import { expect, test } from "vitest";
import { commands } from "vitest/browser";

/**
 * The advocate's mark (docs/card-authoring.md, "The advocate's mark") on the phone: its own card
 * page (`cardHost.ts`) hands the mark its app heard to the body's bridge at mount and on each
 * change, so the phone's body draws the Mac's mark, and loses it with its room once the switch is
 * off. The page runs as the phone's web view holds it, beside a stand-in for the phone's native
 * code.
 */

/** The phone's answer to the page's ask for its scripts' hashes, as CardWebView.swift gives it. */
async function scriptHash(script: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(script));
  return `sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}`;
}

const MARK = {
  fields: [{ field: "scope", value: "both" }],
  percent: 86,
  notSure: false,
  say: "Your advocate's guess, 86% sure",
  sayAlone: "Your advocate's guess",
};

/** The rows holding a place for the mark, and each mark drawn: its option, percent and words. */
const drawn = () =>
  commands.evaluateInFrame(
    { title: "Card body" },
    (() => ({
      rooms: document.querySelectorAll("[data-inf-advocate-room]").length,
      marks: [...document.querySelectorAll("[data-inf-advocate]")].map((mark) => [
        mark.closest("label")?.querySelector("input")?.value,
        getComputedStyle(mark, "::after").content.replaceAll('"', ""),
        mark.getAttribute("aria-label"),
      ]),
    })).toString(),
  );

test("the phone's card page draws the mark it was mounted with, follows a change and drops it when the switch goes off", async () => {
  // What the body said, each time, of whether one of its marks carries the card's percent.
  const carried: boolean[] = [];
  window.webkit = {
    messageHandlers: {
      cardHost: {
        postMessage: async (message) => {
          const asked = message as { type: string; scripts?: string[]; percent?: boolean };
          if (asked.type === "advocate-drawn" && asked.percent !== undefined)
            carried.push(asked.percent);
          return asked.type === "hash" ? Promise.all((asked.scripts ?? []).map(scriptHash)) : null;
        },
      },
    },
  };
  await import("../../ios/Infinitary/CardRuntime/cardHost");
  void window.phoneCard.mount({
    body: `<fieldset><legend>What does the first release search?</legend>
      <label><input type="radio" name="scope" value="titles" required> Titles only</label>
      <label><input type="radio" name="scope" value="both" data-inf-recommended required> Titles and page text</label></fieldset>`,
    theme: "dark",
    fill: [],
    readOnly: false,
    actions: [],
    width: "wide",
    advocate: { on: true, mark: MARK },
  });
  await expect
    .poll(drawn)
    .toEqual({ rooms: 2, marks: [["both", "86%", "Your advocate's guess, 86% sure"]] });
  await expect.poll(() => carried.at(-1)).toBe(true);

  // Another version of the card reached the phone, with no guess of its own yet.
  window.phoneCard.advocate({ on: true, mark: null });
  await expect.poll(drawn).toEqual({ rooms: 2, marks: [] });

  // A guess whose field names no option here: the phone's button carries its percent instead.
  const told = carried.length;
  window.phoneCard.advocate({
    on: true,
    mark: { ...MARK, fields: [{ field: "scope", value: "everything" }] },
  });
  await expect.poll(() => carried.slice(told)).toEqual([false]);
  expect(await drawn()).toEqual({ rooms: 2, marks: [] });

  window.phoneCard.advocate({ on: false, mark: null });
  await expect.poll(drawn).toEqual({ rooms: 0, marks: [] });
});
