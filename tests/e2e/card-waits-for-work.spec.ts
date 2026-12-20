import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { ProjectStore } from "../../src/core/storage/projectStore";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { cardWaitWords } from "../../src/shared/cardWait";
import * as m from "../../src/shared/i18n/messages.generated";
import type { NowGroup } from "../../src/shared/nowPanel";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { MOCK_MODEL_ID, MOCK_PROVIDER_ID } from "./mockModels";
import { startMockProvider } from "./mockProvider";
import { heroShot, regionShot, windowShot } from "./pictures";
import { seedProject } from "./projectSeed";
import { promptInput } from "./prompt";
import { expandDock, nowFrame, nowRow, nowRowGroup, pressRow } from "./rails";
import {
  CLOSE_WORK_PROMPT,
  CONCERN,
  CONCERN_ANSWER,
  CREW_ANSWER,
  CREW_CONCERN,
  cardWaits,
  MARKED_ANSWER,
  PLAIN_ANSWER,
  PLAIN_QUESTION,
  RETURNED_BODY,
} from "./scenarios/cardWaits";
import { cardReply, showCard, shownCard, shownEntry } from "./stack";

/**
 * A replied decision leaves Waiting on you while the work its answer names
 * runs, and comes back when that ends (docs/card-threads.md, "A card that
 * waits for work"). The captain: "after I have respond with my concerns to
 * the card is it's no longer under my decision. It's now kind of waiting for
 * the workers, waiting for other cards to be ready."
 *
 * Replayed from the case it was asked about: one first mate card and two
 * crewmates' cards, all waiting on a fourth task. The first mate's and the
 * crewmates' tools, the card service, the task board and the window are the
 * product's; only the models' words are scripted. The refusals and the lost
 * and failed turns are `cardWaits.test.ts`'s.
 */

/** Pictures of the run for the change's evidence, kept only when a folder is named. */
const evidence = process.env.CARD_WAITS_EVIDENCE;

const WORK = { id: "export-work", key: "HOS-124", title: "Export every column" };
const FIRST = {
  id: "card-fm-screen",
  task: "screen-choice",
  key: "SCR-630",
  title: "Which screen should open first?",
};
const CREW = [
  {
    id: "card-library-sort",
    task: "library-sort",
    key: "LIA-162",
    title: "Sort the library by date or by name?",
  },
  {
    id: "card-index-names",
    task: "index-names",
    key: "INF-373",
    title: "Rename the index columns?",
  },
] as const;
const ALL = [FIRST, ...CREW];
const WAIT_WORDS = cardWaitWords([{ kind: "task", label: WORK.key }]);

/** The three decisions and the work, each in a project whose next key is the one the case had. */
function fixture(): string {
  const userDataDir = scratchDir("infinitary-card-waits-");
  const db = openDatabase(userDataDir);
  const tasks = new TaskService({ db, strict: true });
  const cards = new CardStore(db);
  const projects = new ProjectStore(db);
  const model = { provider: MOCK_PROVIDER_ID, id: MOCK_MODEL_ID };
  const seedIn = (name: string, row: { id: string; key: string; title: string }, open = false) => {
    const [key = "", seq = ""] = row.key.split("-");
    const repoDir = join(userDataDir, "projects", name.toLowerCase());
    const worktreeDir = join(userDataDir, "worktrees", row.id);
    for (const dir of [repoDir, worktreeDir]) mkdirSync(dir, { recursive: true });
    seedProject(db, { id: name.toLowerCase(), name, key, path: repoDir });
    const project = projects.list().find((entry) => entry.key === key);
    if (!project) throw new Error(`The fixture project ${key} is missing`);
    projects.raiseNextSeq(project.id, Number(seq));
    const task = seedTask(tasks, {
      id: row.id,
      title: row.title,
      repoId: name.toLowerCase(),
      ...(open
        ? { status: "queued", gate: { kind: "captain", ref: FIRST.id } }
        : { status: "idle", worktreeDir, model }),
    });
    expect(task.key).toBe(row.key);
  };
  seedIn("Harbour", WORK);
  seedIn("Screens", { ...FIRST, id: FIRST.task, title: "Choose the opening screen" }, true);
  seedIn("Library", { ...CREW[0], id: CREW[0].task, title: "Sort the library" });
  seedIn("Index", { ...CREW[1], id: CREW[1].task, title: "Name the index columns" });
  ALL.forEach((card, index) => {
    const author = card === FIRST ? "firstmate" : "crewmate";
    cards.upsert({
      id: card.id,
      taskId: card.task,
      author,
      meta: author,
      title: card.title,
      body: `<p>${card.title} I recommend the first one.</p>`,
      priority: 20,
      status: "ready",
      createdAt: Date.now() - (ALL.length - index) * 60_000,
      actions: [
        { id: "first", label: "The first one", default: true },
        { id: "second", label: "The second one" },
      ],
    });
  });
  db.close();
  return userDataDir;
}

const openCard = async (page: Page, id: string) =>
  (await page.evaluate(() => window.infinitary.cards.list())).find((card) => card.id === id);

/** The keys the Tasks panel lists under one group, in order. */
const groupKeys = (page: Page, group: NowGroup) =>
  nowFrame(page)
    .locator(`[data-now-group="${group}"] [data-now-row]`)
    .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-now-key")));

const threadWait = (page: Page) => shownEntry(page).locator("[data-thread-waiting]");

async function replyUnder(page: Page, words: string): Promise<void> {
  const reply = cardReply(page);
  await reply.field.click();
  await reply.field.fill(words);
  await reply.send.click();
}

async function expectWaiting(page: Page, card: (typeof ALL)[number], group: NowGroup) {
  await expect.poll(() => nowRowGroup(page, card.key), { timeout: 30_000 }).toBe(group);
  await expect(nowRow(page, card.key).locator("[data-task-mark]")).toHaveAttribute(
    "aria-label",
    new RegExp(`${WAIT_WORDS}$`),
  );
}

test("three replied cards leave Waiting on you for the work they name, through a restart, and return when it closes", async () => {
  test.setTimeout(180_000);
  const userDataDir = fixture();
  const mockProvider = await startMockProvider({
    scenarios: [cardWaits({ first: FIRST, others: CREW, work: WORK })],
  });
  let launched = await launchApp({ userDataDir, reuseMockProvider: mockProvider });
  try {
    const { page, app } = launched;
    await resizeWindow(app, page, { width: 1280, height: 860 });
    await expandDock(page, "now");
    await showCard(page, FIRST.title);
    expect((await groupKeys(page, "waiting")).sort()).toEqual(ALL.map(({ key }) => key).sort());
    if (evidence) await windowShot(page, join(evidence, "1-three-waiting-on-you.png"));

    // An answer that names no wait leaves the card where it was.
    await replyUnder(page, PLAIN_QUESTION);
    await expect(shownEntry(page)).toContainText(PLAIN_ANSWER, { timeout: 30_000 });
    await expect.poll(async () => (await openCard(page, FIRST.id))?.awaiting).toBeUndefined();
    await expect.poll(() => nowRowGroup(page, FIRST.key)).toBe("waiting");

    // One that names the work takes all three off, each saying what it waits
    // for, and the card being read stays in front with its choices.
    await replyUnder(page, CONCERN);
    await expectWaiting(page, FIRST, "queued");
    for (const card of CREW) await expectWaiting(page, card, "working");
    expect(await groupKeys(page, "waiting")).toEqual([]);
    await expect(shownCard(page, FIRST.title)).toBeVisible();
    await expect(shownEntry(page)).toContainText(CONCERN_ANSWER);
    await expect(threadWait(page)).toHaveText(m.cardThreadWaitWork({ waits: WAIT_WORDS }));
    await expect(
      shownEntry(page).getByRole("button", { name: "The first one", exact: true }),
    ).toBeEnabled();
    if (evidence) {
      await windowShot(page, join(evidence, "2-read-card-stays.png"));
      await regionShot(
        page.locator('[data-side-panel="now"]'),
        join(evidence, "3-tasks-after-reply.png"),
      );
    }
    if (process.env.CARD_WAITS_HERO === "1")
      await heroShot(app, page, { region: shownEntry(page), name: "card-waits-for-work" });

    // Moving on lets it go, and its Tasks row opens each again.
    await page.keyboard.press("Escape");
    await expect(shownCard(page, FIRST.title)).toHaveCount(0);
    await pressRow(page, CREW[0].key);
    await expect(shownCard(page, CREW[0].title)).toBeVisible();
    await expect(shownEntry(page)).toContainText(MARKED_ANSWER);
    await expect(threadWait(page)).toHaveText(m.cardThreadWaitWork({ waits: WAIT_WORDS }));
    if (evidence) await windowShot(page, join(evidence, "4-opened-from-its-row.png"));

    // A restart brings nothing back while the work runs.
    await launched.close();
    launched = await launchApp({ userDataDir, reuseMockProvider: mockProvider });
    const after = launched.page;
    await resizeWindow(launched.app, after, { width: 1280, height: 860 });
    await expandDock(after, "now");
    await expectWaiting(after, FIRST, "queued");
    for (const card of CREW) await expectWaiting(after, card, "working");
    expect(await groupKeys(after, "waiting")).toEqual([]);
    for (const card of ALL) await expect(shownCard(after, card.title)).toHaveCount(0);
    if (evidence) await windowShot(after, join(evidence, "5-after-a-restart.png"));

    // The work closes: each author has its turn, and all three come back.
    await promptInput(after).fill(CLOSE_WORK_PROMPT);
    await promptInput(after).press("Enter");
    for (const card of ALL)
      await expect.poll(() => nowRowGroup(after, card.key), { timeout: 45_000 }).toBe("waiting");
    for (const card of ALL) {
      const back = await openCard(after, card.id);
      expect(back?.awaiting).toBeUndefined();
      expect(back?.waitsFor).toBeUndefined();
    }
    expect((await openCard(after, FIRST.id))?.body).toContain(RETURNED_BODY);
    await showCard(after, FIRST.title);
    await expect(threadWait(after)).toHaveCount(0);
    if (evidence) await windowShot(after, join(evidence, "6-all-three-back.png"));
  } finally {
    await launched.close();
    await mockProvider.close();
  }
});

test("a choice on a waiting card opened from the card list's foot ends its wait, whatever the work does", async () => {
  test.setTimeout(120_000);
  const [card, other] = CREW;
  const launched = await launchApp({
    userDataDir: fixture(),
    withMockProvider: true,
    scenarios: [cardWaits({ first: FIRST, others: CREW, work: WORK })],
  });
  try {
    const { page, app } = launched;
    await resizeWindow(app, page, { width: 1280, height: 860 });
    await expandDock(page, "now");
    await showCard(page, card.title);
    // The crewmate that wrote the card answers for it, and only its card waits.
    await replyUnder(page, CREW_CONCERN);
    await expectWaiting(page, card, "working");
    await expect(shownEntry(page)).toContainText(CREW_ANSWER);
    expect((await groupKeys(page, "waiting")).sort()).toEqual([other.key, FIRST.key].sort());

    await page.locator('[data-card-view-switch] [data-card-view="list"] button').click();
    const foot = page.locator("[data-card-list-waiting]");
    await expect(foot).toContainText(m.uiCardListWaiting({ count: 1 }));
    await expect(page.getByRole("option")).toHaveCount(2);
    await foot.getByRole("button", { expanded: false }).click();
    const row = page.locator(`[data-list-waiting-row="${card.id}"]`);
    await expect(row).toContainText(WAIT_WORDS);
    if (evidence) await windowShot(page, join(evidence, "7-card-list-foot.png"));
    await row.click();

    await expect(shownCard(page, card.title)).toBeVisible();
    await shownEntry(page).getByRole("button", { name: "The second one", exact: true }).click();
    await expect.poll(() => openCard(page, card.id), { timeout: 30_000 }).toBeUndefined();
    const detail = await page.evaluate((id) => window.infinitary.tasks.detail(id), card.task);
    expect(detail?.cardWait).toBeUndefined();
    // Naming work never blocks the card's own task on it.
    expect(detail?.blockedBy ?? []).toEqual([]);
    expect(
      (await page.evaluate((id) => window.infinitary.tasks.detail(id), WORK.id))?.status,
    ).not.toBe("done");
  } finally {
    await launched.close();
  }
});
