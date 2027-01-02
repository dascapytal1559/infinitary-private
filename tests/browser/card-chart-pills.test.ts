import { AS_BUILT_WORDS } from "@shared/plugins/bridge";
import { expect, test } from "vitest";
import { commands, page } from "vitest/browser";

/**
 * Intent: the captain's words on a review card's charted options, "that as
 * built chip being at the start of a title annoys" them. On a tradeoff chart,
 * as on an option's own row (card-option-pills.test.tsx), each mark's As built
 * pill follows its title's words on the title's line, ahead of Recommended,
 * and above any description: on the spider tiles of three headings and of
 * two, at an iPad's width and at an iPhone's. Where a tile has no room for
 * both on that line, Recommended wraps under the title, still above the
 * description.
 *
 * Intent: the captain's words on the same tiles, "we need color disintction
 * between title and description": a mark's title is drawn in the primary
 * text color and its description muted, whether or not the author marked the
 * description inf-muted.
 *
 * Intent: the captain's words on a later card, "we're missing a new line
 * between title and description. description should also be a different shade
 * to the title": the same holds where no line break stands between the two,
 * only a <small> or a block, and emphasis inside a title stays in the title.
 * They asked again of a card whose options each wrap both in one <span>.
 *
 * Intent: a card author who draws an option's look inside its label gets a
 * chart that keeps it: only the chart's own radar drawing takes the chart's
 * picture and type rules, so a small picture in a mark's words keeps the size
 * and type the card's own style gave it, at a desktop card's width and at an
 * iPhone's.
 *
 * The phone's own card page (`cardHost.ts`) draws the body with the desktop's
 * chart and frame stylesheet, beside a stand-in for the phone's native code.
 */

/** A review card's two charted questions: three headings and two, each drawing spider tiles. */
const BODY = `
  <fieldset><legend>1. How should a question with a tradeoff table look on a narrow card?</legend>
    <label><input type="radio" name="form" value="keep" required data-inf-current> Keep the switch<br><small class="inf-muted">Three forms to try; one more control on every card.</small></label>
    <label><input type="radio" name="form" value="drop" required data-inf-recommended> Drop the switch<br><small>One look everywhere; the chart stays as upstream draws it.</small></label>
    <label><input type="radio" name="form" value="list" required> List on phones</label>
    <label><input type="radio" name="form" value="other" required data-inf-write-in> Something else</label>
    <table data-inf-tradeoff>
      <tr><td></td><th>Ease of use</th><th>Ship fast</th><th>Upstream fit</th></tr>
      <tr data-inf-option="keep"><td>Keep the switch</td><td data-inf-level="medium">a choice</td><td data-inf-level="high">done</td><td data-inf-level="low">a mode</td></tr>
      <tr data-inf-option="drop"><td>Drop the switch</td><td data-inf-level="high">one look</td><td data-inf-level="high">small</td><td data-inf-level="high">upstream's</td></tr>
      <tr data-inf-option="list"><td>List on phones</td><td data-inf-level="medium">two looks</td><td data-inf-level="medium">medium</td><td data-inf-level="medium">new rule</td></tr>
    </table>
  </fieldset>
  <fieldset><legend>2. Where should the renamed check live?</legend>
    <label><input type="radio" name="place" value="as-built" required data-inf-current data-inf-recommended> Leave it where it is<br><small class="inf-muted">One more file; nothing to move.</small></label>
    <label><input type="radio" name="place" value="move" required> Move it beside the intake checks<br><small class="inf-muted">One place to read; a move to review.</small></label>
    <label><input type="radio" name="place" value="delete" required> Delete it</label>
    <label><input type="radio" name="place" value="other" required data-inf-write-in> Something else</label>
    <table data-inf-tradeoff>
      <tr><td></td><th>Maintainability</th><th>Ship fast</th></tr>
      <tr data-inf-option="as-built"><td>Leave it</td><td data-inf-level="medium">one more file</td><td data-inf-level="high">no move</td></tr>
      <tr data-inf-option="move"><td>Move it</td><td data-inf-level="high">one place</td><td data-inf-level="medium">a move</td></tr>
      <tr data-inf-option="delete"><td>Delete it</td><td data-inf-level="low">no check</td><td data-inf-level="high">nothing</td></tr>
    </table>
  </fieldset>`;

/**
 * The markup of the card the captain reported, in other words: each option a
 * grid of its control and label, its description a <small> straight after its
 * title that only the card's own style sets on a line of its own.
 */
const NO_BREAK = `
  <style>
    .re-q .opt{display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 8px;align-items:baseline;margin:0 0 8px}
    .re-q .opt small{display:block;color:var(--fg-2);font-size:var(--text-xs);margin-top:2px}
  </style>
  <section class="re-q">
  <fieldset><legend>After a restart, from when does a check's time count? (required)</legend>
    <div class="opt"><input type="radio" id="cf-warm" name="count_from" value="warm" required data-inf-recommended><label for="cf-warm">From the <b>second</b> run, once its cache is warm<small>The count judges what lasts after a restart. It gives up each restart's first run, which the log still prints.</small></label></div>
    <div class="opt"><input type="radio" id="cf-first" name="count_from" value="first" data-inf-current><label for="cf-first">From its first run<small>Every run counts. A miss is likely, for a cause the check does not control.</small></label></div>
    <div class="opt"><input type="radio" id="cf-fix" name="count_from" value="fix"><label for="cf-fix">Fill the cache at start, then count from the first run<small>No slow run counts after any restart. It gives up the date: a new fix needs its own review.</small></label></div>
    <div class="opt"><input type="radio" id="cf-else" name="count_from" value="other" data-inf-write-in><label for="cf-else">Something else</label></div>
    <table data-inf-tradeoff><tr><td></td><th>Reliability</th><th>Ship fast</th></tr>
      <tr data-inf-option="warm"><td>Second run</td><td data-inf-level="medium">slow start stays</td><td data-inf-level="high">few misses</td></tr>
      <tr data-inf-option="first"><td>First run</td><td data-inf-level="medium">slow start stays</td><td data-inf-level="low">many misses</td></tr>
      <tr data-inf-option="fix"><td>Fill the cache</td><td data-inf-level="high">slow start gone</td><td data-inf-level="low">a fix and review first</td></tr></table>
  </fieldset>
  </section>`;

/** The pills each mark carries, its option's own tags, in the chart's order. */
const PILLS = [
  ["keep", [AS_BUILT_WORDS]],
  ["drop", ["Recommended"]],
  ["list", []],
  ["as-built", [AS_BUILT_WORDS, "Recommended"]],
  ["move", []],
  ["delete", []],
];

type Box = { left: number; right: number; top: number; bottom: number };
type Mark = {
  value: string;
  title: Box;
  description: Box | null;
  pills: { words: string; box: Box }[];
};

/** The phone's answer to the page's ask for its scripts' hashes, as CardBody.kt and CardWebView.swift give it. */
async function scriptHash(script: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(script));
  return `sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}`;
}

/**
 * Each mark's last line of its title (its words before its description), its
 * description's box, and every pill drawn in it in the order drawn, wherever
 * the stylesheet generates it: a pill is a ::before or ::after box, so a
 * hidden probe anchored to it reads where it paints.
 */
const readMarks = () =>
  commands.evaluateInFrame(
    { title: "Card body" },
    (() => {
      const box = (rect: DOMRect) => ({
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      });
      const paints = (element: Element, which: "::before" | "::after") => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(`[data-probe-pill]${which} { anchor-name: --probe-pill; }`);
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        element.setAttribute("data-probe-pill", "");
        const probe = document.createElement("div");
        probe.style.cssText =
          "position: fixed; visibility: hidden; margin: 0; position-anchor: --probe-pill;" +
          " left: anchor(left); top: anchor(top); width: anchor-size(width); height: anchor-size(height);";
        document.documentElement.append(probe);
        const rect = box(probe.getBoundingClientRect());
        probe.remove();
        element.removeAttribute("data-probe-pill");
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((one) => one !== sheet);
        return rect;
      };
      return [...document.querySelectorAll("[data-inf-tradeoff-pick]")].map((mark) => {
        const words = mark.querySelector("[data-inf-tradeoff-words]") as HTMLElement;
        const description = words.querySelector("small, div:not(:empty)");
        // The title's own text, never a pill: a range over an element would take in its generated boxes.
        const lines: DOMRect[] = [];
        const walker = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          if (
            description &&
            description.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING
          )
            break;
          const range = document.createRange();
          range.selectNodeContents(text);
          lines.push(...[...range.getClientRects()].filter((rect) => rect.width > 0));
        }
        const last = lines.reduce((a, b) => (b.bottom > a.bottom ? b : a));
        const onLast = lines.filter((rect) => rect.top === last.top);
        const pills = [mark, ...mark.querySelectorAll("*")].flatMap((element) =>
          (["::before", "::after"] as const).flatMap((which) => {
            const said = getComputedStyle(element, which).content;
            return /^"(As built|Recommended|Default)"$/.test(said)
              ? [{ words: JSON.parse(said) as string, box: paints(element, which) }]
              : [];
          }),
        );
        return {
          value: mark.getAttribute("data-inf-tradeoff-pick"),
          title: {
            left: Math.min(...onLast.map((rect) => rect.left)),
            right: Math.max(...onLast.map((rect) => rect.right)),
            top: last.top,
            bottom: last.bottom,
          },
          description: description ? box(description.getBoundingClientRect()) : null,
          pills: pills.sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left),
        };
      });
    }).toString(),
  ) as Promise<Mark[]>;

const frameWidth = () =>
  commands.evaluateInFrame(
    { title: "Card body" },
    (() => document.documentElement.clientWidth).toString(),
  ) as Promise<number>;

function expectAfterTitles(marks: Mark[], width: string): void {
  expect(
    marks.map((mark) => [mark.value, mark.pills.map((pill) => pill.words)]),
    width,
  ).toEqual(PILLS);
  for (const mark of marks) {
    for (const { words, box } of mark.pills) {
      const where = `${width}: ${mark.value}'s ${words}`;
      const middle = (box.top + box.bottom) / 2;
      const onTitleLine = middle > mark.title.top && middle < mark.title.bottom;
      // As built always ends the title's line; Recommended follows it there,
      // or under the title where a tile has no room left on that line.
      if (words === AS_BUILT_WORDS || onTitleLine) {
        expect(onTitleLine, `${where} on the title's line`).toBe(true);
        expect(box.left, `${where} after the title's words`).toBeGreaterThanOrEqual(
          mark.title.right,
        );
      } else {
        expect(box.top, `${where} under the title`).toBeGreaterThanOrEqual(mark.title.bottom);
      }
      if (mark.description)
        expect(box.bottom, `${where} above the description`).toBeLessThanOrEqual(
          mark.description.top,
        );
    }
  }
}

const mount = (body: string) =>
  window.phoneCard.mount({
    body,
    theme: "dark",
    fill: [],
    readOnly: false,
    actions: [],
    width: "regular",
  });

/** The body on the phone's card page, mounted once for the file's tests that read it. */
let mounted: Promise<void> | undefined;
const mountBody = () =>
  (mounted ??= (async () => {
    window.webkit = {
      messageHandlers: {
        cardHost: {
          postMessage: async (message) => {
            const asked = message as { type: string; scripts?: string[] };
            return asked.type === "hash"
              ? Promise.all((asked.scripts ?? []).map(scriptHash))
              : null;
          },
        },
      },
    };
    // An iPad Air's portrait width, in points, where a question's tiles sit three across.
    await page.viewport(820, 700);
    await import("../../ios/Infinitary/CardRuntime/cardHost");
    await mount(BODY);
    await expect.poll(async () => (await readMarks()).length).toBe(PILLS.length);
  })());

test("a charted option's As built pill follows its title on the title's line, on spider tiles of three and two headings, at iPad and iPhone widths", async () => {
  await mountBody();
  await page.viewport(820, 700);
  await expect.poll(frameWidth).toBeGreaterThan(402);
  expectAfterTitles(await readMarks(), "iPad");

  // An iPhone 17's width, in points, where the tiles stack in one column.
  await page.viewport(402, 700);
  await expect.poll(frameWidth).toBeLessThanOrEqual(402);
  expectAfterTitles(await readMarks(), "iPhone");
});

/** Whether each mark holding a description draws its title in the primary text color and that description muted. */
const readColors = () =>
  commands.evaluateInFrame(
    { title: "Card body" },
    (() => {
      const resolve = (token: string) => {
        const probe = document.createElement("span");
        probe.style.color = `var(${token})`;
        document.body.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      };
      const primary = resolve("--fg-1");
      const muted = resolve("--fg-3");
      return [...document.querySelectorAll("[data-inf-tradeoff-pick]")].flatMap((mark) => {
        const words = mark.querySelector("[data-inf-tradeoff-words]");
        const description = words?.querySelector("small, div:not(:empty)");
        const title =
          words &&
          document
            .createNodeIterator(words, NodeFilter.SHOW_TEXT, (node) =>
              node.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
            )
            .nextNode();
        if (!description || !title?.parentElement) return [];
        return [
          {
            value: mark.getAttribute("data-inf-tradeoff-pick"),
            title: getComputedStyle(title.parentElement).color === primary,
            description: getComputedStyle(description).color === muted,
          },
        ];
      });
    }).toString(),
  ) as Promise<{ value: string; title: boolean; description: boolean }[]>;
const muted = (value: string) => ({ value, title: true, description: true });

test("a charted option's title is drawn in the primary text color and its description muted", async () => {
  await mountBody();
  expect(await readColors()).toEqual(["keep", "drop", "as-built", "move"].map(muted));
});

test("a charted option's description with no line break before it starts under its title and pills, muted", async () => {
  await mountBody();
  await page.viewport(402, 700);
  const written = {
    small: NO_BREAK,
    div: NO_BREAK.replace(/(<\/?)small>/g, "$1div>"),
    wrapped: NO_BREAK.replace(/(<label[^>]*>)(.*?)<\/label>/g, "$1<span>$2</span></label>"),
  };
  for (const [tag, body] of Object.entries(written)) {
    await mount(body);
    await expect
      .poll(async () => (await readMarks()).map((mark) => mark.value))
      .toEqual(["warm", "first", "fix"]);
    expect(await readColors(), tag).toEqual(["warm", "first", "fix"].map(muted));
    const marks = await readMarks();
    expect(
      marks.map((mark) => mark.pills.map((pill) => pill.words)),
      tag,
    ).toEqual([["Recommended"], [AS_BUILT_WORDS], []]);
    for (const { value, title, description, pills } of marks) {
      const where = `${tag}: ${value}`;
      expect(description?.top, `${where}'s description`).toBeGreaterThanOrEqual(title.bottom);
      for (const { box } of pills) {
        expect(box.bottom, `${where}'s pill above it`).toBeLessThanOrEqual(description?.top ?? 0);
        // Beside the title's last word, or on the next line where the title fills its own.
        if (box.top < title.bottom)
          expect(box.left, `${where}'s pill after the title`).toBeGreaterThanOrEqual(title.right);
      }
    }
  }
});

/** A charted question whose options each draw a 12 px picture in their words, sized by the card's own style alone. */
const PICTURES = `
  <style>.mk{width:12px;height:12px} .count{font-size:9px}</style>
  <fieldset><legend>How should a put-aside card look?</legend>
    <label><input type="radio" name="aside" value="ring" required data-inf-recommended> <svg class="mk"><circle cx="6" cy="6" r="5"/></svg> Blue in its ring</label>
    <label><input type="radio" name="aside" value="grey" required> <svg class="mk"><text class="count" x="1" y="10">2</text></svg> Grey with a count</label>
    <table data-inf-tradeoff><tr><td></td><th>Calm</th><th>Clarity</th></tr>
      <tr data-inf-option="ring"><td>Ring</td><td data-inf-level="low">loud</td><td data-inf-level="high">clear</td></tr>
      <tr data-inf-option="grey"><td>Grey</td><td data-inf-level="high">quiet</td><td data-inf-level="low">muddled</td></tr></table>
  </fieldset>`;

/** Each picture in a mark's words, as drawn, and how the chart draws its own radars. */
const readPictures = () =>
  commands.evaluateInFrame(
    { title: "Card body" },
    (() => {
      const type = (svg: Element) => {
        const text = svg.querySelector("text");
        return text ? getComputedStyle(text).fontSize : null;
      };
      return {
        pictures: [...document.querySelectorAll("[data-inf-tradeoff-words] svg")].map((svg) => {
          const box = svg.getBoundingClientRect();
          return { width: box.width, height: box.height, type: type(svg) };
        }),
        radars: [...document.querySelectorAll("[data-inf-tradeoff-pick] > svg")].map((svg) => ({
          display: getComputedStyle(svg).display,
          type: type(svg),
        })),
      };
    }).toString(),
  ) as Promise<{
    pictures: { width: number; height: number; type: string | null }[];
    radars: { display: string; type: string | null }[];
  }>;

test("a picture in a charted option's words keeps the size and type its card gave it, at desktop and iPhone widths", async () => {
  await mountBody();
  await mount(PICTURES);
  await expect.poll(async () => (await readPictures()).pictures.length).toBe(2);
  for (const [where, width] of [
    ["desktop", 800],
    ["iPhone", 402],
  ] as const) {
    await page.viewport(width, 700);
    await expect.poll(frameWidth).toBeLessThanOrEqual(width);
    const { pictures, radars } = await readPictures();
    expect(pictures, where).toEqual([
      { width: 12, height: 12, type: null },
      { width: 12, height: 12, type: "9px" },
    ]);
    expect(radars, where).toEqual([
      { display: "block", type: "11px" },
      { display: "block", type: "11px" },
    ]);
  }
});
