import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { APP_WINDOW, openSize, openWindow } from "./window";

/**
 * Intent: the captain's report that the last turn's lines "can get cut off
 * mid word" and their ask "i think we should preserve full words", with
 * their later ask to "show more of the lastest turn from both human and
 * firstmate": the newest message takes their words on up to 2 lines and the
 * reply on the rest of 5, the older round keeps one (docs/composer.md "The
 * last turn"). Fixture: the captain's own conversations in their pictures.
 * Failure: an ellipsis after part of a word or before a word that fits, more
 * lines than the rule gives, words drawn past the cut, a one-line bubble
 * wider than the words it shows, or a cut that stays put as the width
 * changes.
 */

const LONG = {
  ask: "Tell me about infinitarys panels and how does iphone get the desktop's panels when there is no window open on the computer, and whether a panel I build there shows up on the phone at all",
  reply:
    "I haven't checked the code yet, so I started a read-only crewmate to explain the panels and how your iPhone gets the desktop's panels. It will say what reaches the phone and what stays on the computer, then put what it finds on a card for you, with the files it read and anything it could not settle from the code alone.",
};

const BREAKING_SPACE = /[^\S   ]/;

function words(who: "you" | "firstmate", round: "newest" | "older" = "newest"): HTMLElement {
  const pair = round === "older" ? "[data-older]" : ":not([data-older]):not([data-leaving])";
  const found = document.querySelector<HTMLElement>(
    `[data-last-turn] [data-last-turn-pair]${pair} [data-last-turn-bubble="${who}"] [data-last-turn-words]`,
  );
  if (!found) throw new Error(`The window drew no ${who} words`);
  return found;
}

function ellipsisWidth(node: HTMLElement): number {
  const probe = document.createElement("span");
  probe.textContent = "…";
  const style = getComputedStyle(node);
  probe.style.font = style.font;
  probe.style.letterSpacing = style.letterSpacing;
  probe.style.position = "fixed";
  probe.style.whiteSpace = "pre";
  document.body.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

/**
 * What a line draws, read off the page's layout: the box the line holds,
 * and the characters drawn whole before the ellipsis, which the browser
 * hides once one no longer fits beside it (`text-overflow: ellipsis`).
 */
function drawn(node: HTMLElement) {
  const text = node.firstChild;
  if (!(text instanceof Text)) throw new Error("The words are not one text");
  const box = node.getBoundingClientRect().width;
  const range = document.createRange();
  const widthTo = (end: number) => {
    range.setStart(text, 0);
    range.setEnd(text, end);
    return range.getBoundingClientRect().width;
  };
  const whole = widthTo(text.length);
  if (whole <= box + 0.5) return { cut: false as const, whole: text.data };
  const ellipsis = ellipsisWidth(node);
  let shown = 0;
  while (shown < text.length && widthTo(shown + 1) + ellipsis <= box + 0.01) shown++;
  return {
    cut: true as const,
    whole: text.data,
    shown: text.data.slice(0, shown),
    hidden: text.data.charAt(shown),
    spare: box - widthTo(shown) - ellipsis,
    hiddenWidth: widthTo(shown + 1) - widthTo(shown),
  };
}

const LINE = 18;

/**
 * What a wrapped node draws: the lines it is tall, and the words before its
 * ellipsis, read from where the page puts the ellipsis, the characters on
 * it and what the pointer finds past it.
 */
function wrapped(node: HTMLElement) {
  const text = node.firstChild;
  if (!(text instanceof Text)) throw new Error("The words are not one text");
  const box = node.getBoundingClientRect();
  const lines = Math.round(box.height / LINE);
  const mark = getComputedStyle(node, "::after");
  if (mark.content !== '"…"')
    return { cut: false as const, lines, over: node.scrollHeight - box.height };
  const x = Number.parseFloat(mark.left);
  const line = Math.round(Number.parseFloat(mark.top) / LINE);
  const range = document.createRange();
  const at = (end: number) => {
    range.setStart(text, end - 1);
    range.setEnd(text, end);
    const rect = range.getBoundingClientRect();
    return {
      line: Math.floor((rect.top + rect.height / 2 - box.top) / LINE),
      reach: rect.right - box.left,
    };
  };
  let end = 0;
  while (end < text.length) {
    const next = at(end + 1);
    if (next.line > line || (next.line === line && next.reach > x + 0.5)) break;
    end++;
  }
  // A space that hangs at a line's end has no width, so it reads as on the line.
  while (end > 0 && BREAKING_SPACE.test(text.data.charAt(end - 1))) end--;
  const ellipsis = ellipsisWidth(node);
  // The next word, which the ellipsis must have left out for want of room.
  let after = end + 1;
  while (after < text.length && !BREAKING_SPACE.test(text.data.charAt(after))) after++;
  const following = at(after);
  const past = document.elementFromPoint(
    box.left + x + ellipsis + 3,
    box.top + line * LINE + LINE / 2,
  );
  return {
    cut: true as const,
    lines,
    line,
    shown: text.data.slice(0, end),
    hidden: text.data.charAt(end),
    fitsMore: following.line === line && following.reach + ellipsis <= box.width,
    spills: x + ellipsis - box.width,
    drawnPast: past === node,
  };
}

/** Each width from the app's window down to a third of it, as rails beside the input and a larger Size narrow it, without a new draw. */
async function eachWidth(check: (width: number) => Promise<void>): Promise<void> {
  for (let width = APP_WINDOW.width; width >= APP_WINDOW.width / 3; width -= 20) {
    await page.viewport(width, APP_WINDOW.height);
    await expect.poll(() => window.innerWidth).toBe(width);
    await check(width);
  }
}

test("the newest message wraps to its lines and the older one keeps one, each ending on a whole word", async () => {
  const home = await seededHome({ theme: "dark", rounds: [LONG] });
  const bridge = fakeBridge(subscribed(home));
  await openSize();
  await openWindow(bridge);
  await expect
    .poll(() => document.querySelector("[data-last-turn-bubble='firstmate']"))
    .not.toBeNull();

  let cuts = 0;
  await eachWidth(async (width) => {
    // The strip's box holds the two one-line rounds' room, whatever it shows.
    await expect
      .poll(() => document.querySelector("[data-last-turn]")?.getBoundingClientRect().height)
      .toBe(98);
    for (const who of ["you", "firstmate"] as const) {
      const limit = () => (who === "you" ? 2 : 5 - wrapped(words("you")).lines);
      await expect
        .poll(
          () => {
            const found = wrapped(words(who));
            if (found.lines > limit()) return `${found.lines} lines`;
            if (!found.cut) return found.over > 1 ? "words past the last line" : "whole words";
            return BREAKING_SPACE.test(found.hidden) &&
              !/\s$/.test(found.shown) &&
              found.line === limit() - 1 &&
              !found.fitsMore &&
              found.spills <= 0.5 &&
              !found.drawnPast
              ? "whole words"
              : JSON.stringify(found);
          },
          { message: `${who} at a ${width}px page` },
        )
        .toBe("whole words");
      if (wrapped(words(who)).cut) cuts++;
      expect(words(who).textContent, "the node keeps all its words").toBe(
        who === "you" ? LONG.ask : LONG.reply,
      );
    }
    // Once the round's entrance has come to rest.
    await expect
      .poll(
        () => {
          const mark = document
            .querySelector("[data-last-turn-pair] [data-last-turn-mark]")
            ?.getBoundingClientRect();
          if (!mark) return Number.NaN;
          const first = words("firstmate").getBoundingClientRect().top + LINE / 2;
          return Math.abs(mark.top + mark.height / 2 - first);
        },
        { message: `the mark beside the first line at a ${width}px page` },
      )
      .toBeLessThan(0.6);
  });
  expect(cuts, "some widths cut each text").toBeGreaterThan(20);

  // A short message makes the long round the older one, on one line each again.
  await page.viewport(APP_WINDOW.width, APP_WINDOW.height);
  const short = { ask: "Start it.", reply: "Started.", at: Date.now() };
  const message = (id: string, at: number, you: string, reply: string) => ({
    id,
    at,
    kind: "message" as const,
    you,
    reply: { text: reply, eligibility: "completed" as const },
  });
  bridge.answer("inf:conversation:thread", {
    rounds: [
      message("short", short.at, short.ask, short.reply),
      message("long", short.at - 60_000, LONG.ask, LONG.reply),
    ],
    more: false,
  });
  bridge.push("inf:events", [
    { type: "user_turn", text: short.ask, askId: "short", sentAt: short.at },
    { type: "firstmate_reply", text: short.reply, askId: "short" },
  ]);
  await expect.poll(() => words("you").textContent).toBe(short.ask);
  await expect.poll(() => words("you", "older").textContent).toBe(LONG.ask);

  let narrowed = 0;
  await eachWidth(async (width) => {
    for (const who of ["you", "firstmate"] as const) {
      const node = words(who, "older");
      await expect
        .poll(
          () => {
            const line = drawn(node);
            if (!line.cut) return "whole";
            return BREAKING_SPACE.test(line.hidden) &&
              !/\s$/.test(line.shown) &&
              line.spare < line.hiddenWidth
              ? "whole words"
              : `cut at ${JSON.stringify(line.shown)}|${JSON.stringify(line.hidden)} with ${line.spare.toFixed(1)}px spare`;
          },
          { message: `older ${who} at a ${width}px page` },
        )
        .toMatch(/^whole/);
      const line = drawn(node);
      if (line.cut) narrowed++;
      expect(line.whole, "the line keeps all its words").toBe(
        who === "you" ? LONG.ask : LONG.reply,
      );
    }
  });
  expect(narrowed, "some widths cut each line").toBeGreaterThan(2);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
