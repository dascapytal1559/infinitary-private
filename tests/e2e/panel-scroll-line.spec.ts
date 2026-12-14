import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { appPathsFor } from "../../src/core/paths";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { resizeWindow, settled, tokenPx } from "./layout";
import { nowFrame } from "./rails";

// The side panels' scroll line, through the window (the captain's ask: "one
// thin line to show the height of the whole div and then a slightly thicker
// portion of that line to be the viewable content", taking room "if the panel
// is big enough for it to be scrolled" only). The numbers below are the design
// skill's, components/panel/Panel.prompt.md, "The scroll line".
const INSET = 4;
const FROM_END = 4.5;

const panel = (page: Page, id: string) => page.locator(`[data-side-panel="${id}"]`);
const bodyOf = (page: Page, id: string) => panel(page, id).locator("[data-side-panel-body]");
const lineOf = (page: Page, id: string) => panel(page, id).locator("[data-panel-scroll-line]");

const scrolled = (body: Locator) =>
  body.evaluate((el) => ({
    top: el.scrollTop,
    view: el.clientHeight,
    range: el.scrollHeight - el.clientHeight,
  }));

/** The line and its thumb measured against the scroll area they stand for. */
async function geometry(page: Page, id: string) {
  const [body, line, thumb, host] = await Promise.all(
    [
      bodyOf(page, id),
      lineOf(page, id),
      lineOf(page, id).locator("[data-panel-scroll-thumb]"),
      panel(page, id),
    ].map((part) => part.boundingBox()),
  );
  if (!body || !line || !thumb || !host) throw new Error("The scroll line is not drawn");
  return {
    body,
    line,
    thumb,
    fromTop: line.y - body.y,
    fromBottom: body.y + body.height - (line.y + line.height),
    fromEnd: host.x + host.width - (thumb.x + thumb.width / 2),
    above: thumb.y - line.y,
    below: line.y + line.height - (thumb.y + thumb.height),
  };
}

// biome-ignore lint/correctness/noEmptyPattern: Playwright fixture signature.
test("a side panel draws a scroll line only while it overflows, and the line scrolls it", async ({}) => {
  const userDataDir = scratchDir("infinitary-scroll-line-");
  const db = openDatabase(userDataDir);
  const tasks = new TaskService({ db, strict: true });
  for (let i = 1; i <= 30; i++)
    seedTask(tasks, { id: `sounding-${i}`, title: `Check sounding ${i}`, status: "idle" });
  db.close();
  const launched = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { app, page } = launched;
    const body = bodyOf(page, "now");
    const line = lineOf(page, "now");
    const row = nowFrame(page).locator("[data-now-row]").first();
    const rowWidth = () => row.boundingBox().then((box) => box?.width);

    // Room for every row: nothing draws.
    await resizeWindow(app, page, { width: 1440, height: 1600 });
    await expect(nowFrame(page).locator("[data-now-row]")).toHaveCount(30, { timeout: 30_000 });
    await expect.poll(async () => (await scrolled(body)).range).toBe(0);
    await expect(line).toHaveCount(0);
    const fitting = await settled(page, rowWidth);
    // A row spans the panel less the body's two margins: no lane is kept.
    const panelWidth = (await panel(page, "now").boundingBox())?.width ?? 0;
    expect(fitting).toBe(panelWidth - 2 * (await tokenPx(page, "--space-4")));

    // A shorter window: the list overflows, the line draws, the rows keep their width.
    await resizeWindow(app, page, { width: 1440, height: 640 });
    await expect(line).toBeVisible();
    expect(await settled(page, rowWidth)).toBe(fitting);
    const start = await settled(page, () => geometry(page, "now"));
    const { view, range } = await scrolled(body);
    expect(start.fromTop).toBeCloseTo(INSET, 0);
    expect(start.fromBottom).toBeCloseTo(INSET, 0);
    expect(start.fromEnd).toBeCloseTo(FROM_END, 0);
    expect(start.above).toBeCloseTo(0, 0);
    expect(start.thumb.height).toBeCloseTo((start.line.height * view) / (view + range), -0.5);

    // The thumb follows the scroll to the end.
    await body.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect.poll(async () => Math.round((await geometry(page, "now")).below)).toBe(0);

    // A wheel over the line scrolls the body.
    await body.evaluate((el) => el.scrollTo(0, 0));
    const x = start.line.x + start.line.width / 2;
    await page.mouse.move(x, start.line.y + start.line.height / 2);
    await page.mouse.wheel(0, 100);
    await expect.poll(async () => (await scrolled(body)).top).toBe(Math.min(100, range));

    // A press on the track below the thumb scrolls a page toward it.
    await body.evaluate((el) => el.scrollTo(0, 0));
    await expect.poll(async () => Math.round((await geometry(page, "now")).above)).toBe(0);
    await page.mouse.click(x, start.line.y + start.line.height - 1);
    await expect.poll(async () => (await scrolled(body)).top).toBe(Math.min(view, range));

    // Dragging the thumb by half its travel scrolls half the range.
    await body.evaluate((el) => el.scrollTo(0, 0));
    await expect.poll(async () => Math.round((await geometry(page, "now")).above)).toBe(0);
    const travel = start.line.height - start.thumb.height;
    await page.mouse.move(x, start.thumb.y + start.thumb.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, start.thumb.y + start.thumb.height / 2 + travel / 2, { steps: 4 });
    await expect(line).toHaveAttribute("data-dragging", "");
    await page.mouse.up();
    await expect(line).not.toHaveAttribute("data-dragging", "");
    expect((await scrolled(body)).top).toBeCloseTo(range / 2, -1);

    // The room back while the thumb is held: the line leaves and takes the drag
    // with it, so the window takes the pointer again.
    await body.evaluate((el) => el.scrollTo(0, 0));
    await expect.poll(async () => Math.round((await geometry(page, "now")).above)).toBe(0);
    await page.mouse.move(x, start.thumb.y + start.thumb.height / 2);
    await page.mouse.down();
    await expect(line).toHaveAttribute("data-dragging", "");
    await resizeWindow(app, page, { width: 1440, height: 1600 });
    await expect(line).toHaveCount(0);
    await expect(page.locator("html")).not.toHaveAttribute("data-panel-scrolling", "");
    await page.mouse.up();

    // The line that returns holds no drag: the pointer passing over it scrolls nothing.
    await resizeWindow(app, page, { width: 1440, height: 640 });
    await expect(line).toBeVisible();
    await page.mouse.move(x, start.line.y + start.line.height / 2, { steps: 4 });
    await expect(line).not.toHaveAttribute("data-dragging", "");
    expect((await scrolled(body)).top).toBe(0);
  } finally {
    await launched.close();
  }
});

// biome-ignore lint/correctness/noEmptyPattern: Playwright fixture signature.
test("a newest-last panel's thumb rests at the bottom and rises as the person scrolls back", async ({}) => {
  const userDataDir = scratchDir("infinitary-scroll-line-newest-");
  const dir = join(appPathsFor(userDataDir).personalWorkspaceDir, "log");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "manifest.json"),
    JSON.stringify({
      title: "Log",
      placement: { x: "left", y: "top" },
      presence: { always: true },
      newestLast: true,
    }),
  );
  writeFileSync(
    join(dir, "panel.tsx"),
    `export default function Panel() {
  return <div>{Array.from({ length: 60 }, (_, i) => <div key={i}>Reading {i + 1}</div>)}</div>;
}
`,
  );
  const launched = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { app, page } = launched;
    await resizeWindow(app, page, { width: 1440, height: 800 });
    const body = bodyOf(page, "log");
    const line = lineOf(page, "log");
    await expect(line).toBeVisible({ timeout: 30_000 });
    const rest = await settled(page, () => geometry(page, "log"));
    expect((await scrolled(body)).top).toBe(0);
    expect(rest.below).toBeCloseTo(0, 0);
    expect(rest.above).toBeGreaterThan(0);

    // Scrolled back to the oldest line, the thumb is at the top.
    await body.evaluate((el) => el.scrollTo(0, -el.scrollHeight));
    await expect.poll(async () => Math.round((await geometry(page, "log")).above)).toBe(0);

    // Dragged back down, the body returns to its newest line.
    const at = await geometry(page, "log");
    const x = at.line.x + at.line.width / 2;
    await page.mouse.move(x, at.thumb.y + at.thumb.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, at.line.y + at.line.height, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await scrolled(body)).top).toBe(0);
  } finally {
    await launched.close();
  }
});
