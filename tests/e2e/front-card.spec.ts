import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { appPathsFor, crewmateSessionsDir } from "../../src/core/paths";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { crewComposer, crewmateView } from "./crewmateTab";
import { launchApp } from "./launch";
import { windowShot } from "./pictures";
import { pressRow } from "./rails";
import { cardThread, noteDone, showCard, shownCard, shownEntry, stageAtRest } from "./stack";
import { seedCrewTranscript } from "./transcriptFixtures";
import { pressKey, runFromSearch } from "./windowKeys";

const evidence = process.env.INFINITARY_FRONT_CARD_EVIDENCE_DIR;
const shoot = async (page: Parameters<typeof windowShot>[0], name: string) => {
  if (evidence) await windowShot(page, join(evidence, name));
};

const OWNER = "front-card-owner";
const SESSION = "5b2d7c1e-4f00-4a6b-9e21-6c1f0e8d3a40";
const DASHBOARD = { id: "card-owner-dashboard", title: "Checkout speed: tonight's readings" };
const DECISION = { id: "card-owner-round-two", title: "Start round two of the checkout work?" };

function seeded(): string {
  const userDataDir = scratchDir("infinitary-front-card-");
  const db = openDatabase(userDataDir);
  const base = Date.now() - 60 * 60_000;
  const at = base;
  const tasks = new TaskService({ db, strict: true, now: () => at });
  seedTask(tasks, {
    id: OWNER,
    title: "Own the checkout speed initiative",
    intent: { goal: "Checkout loads in under a second.", userWords: "own the checkout work" },
    status: "idle",
    // Only a recorded conversation tells the launch its start finished; without
    // one the app starts it again, and a failed start takes the Crewmate tab away.
    // The Crewmate tab reads the current session from this path, so it is whole.
    sessionFile: join(crewmateSessionsDir(appPathsFor(userDataDir), OWNER), `${SESSION}.jsonl`),
  });
  tasks.setPinned(OWNER, true, { actor: "captain" });
  const cards = new CardStore(db);
  cards.upsert({
    id: DASHBOARD.id,
    taskId: OWNER,
    title: DASHBOARD.title,
    author: "crewmate",
    priority: 50,
    meta: "Own the checkout speed initiative",
    body: "<p>Goal 1, faster at the slow end: <strong>1.4 s</strong>, aiming for 1 s.</p><p>Goal 2, fewer failed payments: <strong>0.6%</strong>, under the 1% limit.</p>",
    status: "ready",
    createdAt: base + 5 * 60_000,
    actions: [],
  });
  cards.upsert({
    id: DECISION.id,
    taskId: OWNER,
    title: DECISION.title,
    author: "crewmate",
    priority: 50,
    meta: "Own the checkout speed initiative",
    body: "<p>Round one cut the slow end from 2.1 s to 1.4 s. Round two moves the payment step earlier.</p>",
    status: "ready",
    createdAt: base + 10 * 60_000,
    actions: [
      { id: "start", label: "Start round two", default: true },
      { id: "wait", label: "Not now" },
    ],
  });
  cards.markFront(OWNER, DASHBOARD.id);
  db.close();
  const iso = (minutes: number) => new Date(base + minutes * 60_000).toISOString();
  let n = 0;
  const line = (minutes: number, type: string, extra: object) => ({
    type,
    sessionId: SESSION,
    isSidechain: false,
    uuid: `u${n++}`,
    timestamp: iso(minutes),
    ...extra,
  });
  seedCrewTranscript(userDataDir, OWNER, `${SESSION}.jsonl`, [
    line(1, "user", {
      message: { role: "user", content: "Goal: checkout loads in under a second." },
    }),
    line(2, "assistant", {
      message: {
        id: "m1",
        role: "assistant",
        content: [
          { type: "text", text: "I'll read tonight's timings and put them on the dashboard." },
        ],
      },
    }),
  ]);
  return userDataDir;
}

// INF-802's approved plan (the captain's answers: opens = front-card, talk =
// thread-only): an owner's Tasks row opens the front card its crewmate
// marked, its thread beside it while empty, with the waiting decision on a
// line of its own and no Got it; its Crewmate tab replays the session and
// sends the captain to that thread instead of a prompt.
test("a pinned owner's row opens its front card, with its thread beside it and the waiting decision on a line", async () => {
  const launched = await launchApp({ userDataDir: seeded() });
  try {
    const { page } = launched;
    const key = await page.evaluate(
      async (id) => (await window.infinitary.tasks.detail(id)).key,
      OWNER,
    );
    // A card with its thread open folds the rails away, so the row is pressed
    // from the decision, which is also the card the row used to open.
    await showCard(page, DECISION.title);
    await stageAtRest(page);
    await pressRow(page, key);
    await stageAtRest(page);
    await expect(shownCard(page, DASHBOARD.title)).toBeVisible();
    await expect(cardThread(page, DASHBOARD.id)).toBeVisible();
    await expect(noteDone(page)).toHaveCount(0);
    const waiting = shownEntry(page).locator(`[data-front-waiting="${DECISION.id}"]`);
    await expect(waiting).toContainText(DECISION.title);
    await shoot(page, "after-row-opens.png");

    await pressKey(waiting.locator("[data-front-waiting-open]"), "Enter");
    await stageAtRest(page);
    await expect(shownCard(page, DECISION.title)).toBeVisible();

    await runFromSearch(launched.app, page, "cards.show-crewmate");
    const view = crewmateView(page, OWNER);
    await expect(view).toBeVisible();
    await expect(crewComposer(view)).toHaveCount(0);
    await expect(view.locator(`[data-crew-front="${DASHBOARD.id}"]`)).toContainText(
      DASHBOARD.title,
    );
    await stageAtRest(page);
    await shoot(page, "after-crewmate-tab.png");
    await view.locator("[data-crew-front-open]").click();
    await stageAtRest(page);
    await expect(shownCard(page, DASHBOARD.title)).toBeVisible();
  } finally {
    await launched.close();
  }
});
