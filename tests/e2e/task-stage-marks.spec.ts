import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { hostEnv } from "../../src/core/hostEnv";
import { armWatch } from "../../src/core/orchestrator/checkWatch";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import type { NowGroup } from "../../src/shared/nowPanel";
import type { WorkShape } from "../../src/shared/routingPolicy";
import type { TaskStage } from "../../src/shared/taskStage";
import { scratchDir } from "../helpers/scratchDirs";
import { seedDelivery } from "../helpers/taskDelivery";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { regionShot } from "./pictures";
import { seedHostedOrigins, seedProject } from "./projectSeed";
import {
  dockFrameElement,
  expandDock,
  nowRow,
  openGroup,
  openRecord,
  pressRow,
  recordCard,
  taskKeyLinks,
} from "./rails";
import { minimizeForLegacyView, shownCard } from "./stack";
import { setThemeViaSettings } from "./theme";

/**
 * INF-1395's approved plan, part stage-marks-app: a task's mark is drawn as the stage it stands
 * at, its color says who it is with, and the record's pill names the stage before the status.
 * What each stage draws is `TaskStatusMark.test.tsx`'s, and a crewmate at work needs a running
 * turn, so its orange is `task-crewmate.spec.ts`'s.
 */

const ANSWER: WorkShape = {
  kind: "research",
  kind_source: "classifier:test",
  deliverable: "answer",
};
const WHICH_CHART = "Which chart should the plan follow?";
const PUT_ASIDE = "Which harbour comes first?";

type Look = {
  id: string;
  title: string;
  /** The record pill's words, where the record opens without bringing a put-aside card back. */
  pill?: string;
  stage: TaskStage;
  color: "--accent" | "--fg-2" | "--fg-3";
  /** Whether the thin ring stands outside the shape. */
  ringed?: true;
  /** Where the Tasks panel lists it. */
  group: NowGroup;
};

const LOOKS: readonly Look[] = [
  {
    id: "later",
    title: "Paint the lighthouse",
    pill: "In backlog",
    stage: "backlog",
    color: "--fg-3",
    group: "backlog",
  },
  {
    id: "next",
    title: "Order the buoys",
    pill: "Waiting to start",
    stage: "start",
    color: "--fg-2",
    group: "queued",
  },
  {
    id: "plan",
    title: "Compare two tide tables",
    pill: "Plan · Idle",
    stage: "plan",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "asks",
    title: "Plan the harbour chart",
    pill: "Plan · Waiting on you",
    stage: "plan",
    color: "--accent",
    ringed: true,
    group: "waiting",
  },
  {
    id: "build",
    title: "Draw the harbour map",
    pill: "Build · Idle",
    stage: "build",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "aside",
    title: "Sound the inner basin",
    stage: "build",
    color: "--accent",
    group: "waiting",
  },
  {
    id: "stopped",
    title: "Print the pilot book",
    pill: "Build · Interrupted",
    stage: "build",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "timer",
    title: "Read the tide gauge",
    pill: "Build · Working",
    stage: "build",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "checks",
    title: "Check the harbour map",
    pill: "Check · Working",
    stage: "check",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "again",
    title: "Fix the depth labels",
    pill: "Check · Idle",
    stage: "check",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "done",
    title: "Publish the sea chart",
    pill: "Shipped · Done",
    stage: "shipped",
    color: "--fg-2",
    group: "landed",
  },
];

function repository(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: dir,
      env: hostEnv({ HOME: dir, GIT_CONFIG_GLOBAL: "/dev/null" }),
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  git("init", "--initial-branch=main");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@localhost",
    "commit",
    "--allow-empty",
    "-m",
    "chore: seed",
  );
  return git("rev-parse", "HEAD");
}

function fixture(): string {
  const userDataDir = scratchDir("infinitary-stage-marks-");
  const project = join(userDataDir, "harbour");
  repository(project);
  const db = openDatabase(userDataDir);
  const now = Date.now();
  seedProject(db, {
    id: "harbour",
    path: project,
    name: "Harbour",
    setupKind: "clone",
    origin: "https://github.com/o/harbour.git",
    runsOn: null,
    delivery: "direct-pr",
    addedAt: now,
    key: "HAR",
  });
  // The top bar counts a project's tasks once there are two to choose between.
  const bay = join(userDataDir, "bay");
  repository(bay);
  seedProject(db, {
    id: "bay",
    path: bay,
    name: "Bay",
    delivery: "direct-pr",
    addedAt: now,
    key: "BAY",
  });
  seedHostedOrigins(db, userDataDir);
  const tasks = new TaskService({ db, strict: true });
  const cards = new CardStore(db);
  const title = (id: string) => LOOKS.find((look) => look.id === id)?.title ?? id;
  const started = (id: string, status: "idle" | "interrupted", shape?: WorkShape) => {
    const worktreeDir = join(userDataDir, "worktrees", id);
    const head = repository(worktreeDir);
    seedTask(tasks, {
      id,
      title: title(id),
      repoId: "harbour",
      status,
      worktreeDir,
      ...(shape ? { shape } : {}),
    });
    return head;
  };
  const asks = (taskId: string, words: string) =>
    cards.upsert({
      id: `card-${taskId}`,
      taskId,
      author: "crewmate",
      title: words,
      meta: "",
      body: "<p>Two would do.</p>",
      priority: 0,
      actions: [
        { id: "first", label: "The first", default: true },
        { id: "second", label: "The second" },
      ],
      status: "ready",
      createdAt: now,
    });

  const waiting = (id: string, seed: Partial<Parameters<typeof seedTask>[1]>) =>
    seedTask(tasks, { id, title: title(id), repoId: "harbour", status: "queued", ...seed });
  waiting("later", { startPolicy: "on-request" });
  waiting("next", { gate: { kind: "at-time", until: now + 30 * 24 * 60 * 60_000 } });
  // In the backlog, with a card up: it stands at its real stage while it asks.
  waiting("asks", { startPolicy: "on-request", shape: ANSWER });
  asks("asks", WHICH_CHART);

  started("plan", "idle", ANSWER);
  started("build", "idle");
  started("aside", "idle");
  asks("aside", PUT_ASIDE);
  started("stopped", "interrupted");
  started("timer", "idle");
  tasks.placement.setGate("timer", { kind: "at-time", until: now + 7 * 24 * 60 * 60_000 });
  const head = started("checks", "idle");
  // Its first read stands an hour out, past the journey: this fixture has no forge to answer it.
  seedDelivery(tasks, "checks", {
    mode: "direct-pr",
    prNumber: 57,
    headSha: head,
    ci: "pending",
    ciWatch: { ...armWatch(undefined, head, now), nextAt: now + 60 * 60_000 },
  });
  // Its checks failed an hour ago; the version it works on since has no reading of its own.
  started("again", "idle");
  seedDelivery(tasks, "again", { mode: "direct-pr" }, { kind: "ci", text: "Checks failed on #58" });
  started("done", "idle");
  tasks.close("done", { status: "done", reason: "merged", actor: "host" });
  db.close();
  return userDataDir;
}

/** The stage a mark is drawn at, the color it paints, and whether a ring stands outside it. */
function drawn(mark: Locator) {
  return mark.evaluate((svg) => ({
    stage: svg.getAttribute("data-task-stage"),
    color: getComputedStyle(svg).color,
    ringed: svg.querySelector("[data-task-ring]") !== null,
  }));
}

const colorOf = (page: Page, token: string) =>
  page.evaluate((name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }, token);

test("a task's mark is its stage, its color who it is with, and its pill names both", async () => {
  const app = await launchApp({ userDataDir: fixture(), withMockProvider: true });
  const pictures = process.env.FM_STAGE_PICTURES;
  try {
    const { page } = app;
    await resizeWindow(app.app, page, { width: 1440, height: 1000 });
    await minimizeForLegacyView(page, PUT_ASIDE);
    await expandDock(page, "now");
    const board = await page.evaluate(() => window.infinitary.tasks.board());
    const keyOf = (id: string) => {
      const row = board.tasks.find((task) => task.id === id);
      if (!row) throw new Error(`Missing fixture task ${id}`);
      return row.key;
    };
    // A press on a row whose card is up shows the card; the key in its head opens the record.
    const openTask = async (id: string) => {
      if (id !== "asks") return openRecord(page, keyOf(id), id);
      await pressRow(page, keyOf(id));
      const head = shownCard(page, WHICH_CHART).locator("[data-card-head] [data-card-key]");
      await taskKeyLinks(head).first().click();
      await expect(recordCard(page)).toHaveAttribute("data-task-record", id);
      await expect(recordCard(page)).toHaveCSS("opacity", "1");
    };
    for (const group of new Set(LOOKS.map((look) => look.group))) await openGroup(page, group);
    if (pictures) {
      mkdirSync(pictures, { recursive: true });
      for (const theme of ["light", "dark"] as const) {
        await setThemeViaSettings(page, theme);
        await regionShot(
          page.locator("[data-project-focus-pill]"),
          join(pictures, `top-bar-${theme}.png`),
        );
        await regionShot(dockFrameElement(page, "now"), join(pictures, `tasks-list-${theme}.png`));
        for (const look of LOOKS) {
          if (!look.pill) continue;
          await openTask(look.id);
          await regionShot(
            recordCard(page).locator("[data-record-chrome]"),
            join(pictures, `pill-${look.id}-${theme}.png`),
          );
          if (look.id === "checks")
            await regionShot(recordCard(page), join(pictures, `record-${theme}.png`));
        }
      }
    }

    for (const look of LOOKS) {
      await test.step(`${look.id} in the list`, async () => {
        const mark = nowRow(page, keyOf(look.id)).locator("[data-task-mark]");
        expect(await drawn(mark)).toEqual({
          stage: look.stage,
          ringed: look.ringed === true,
          color: await colorOf(page, look.color),
        });
      });
    }
    // The crew's own orange is a running turn's; every wait here counts idle.
    const count = (which: string) =>
      page.locator(`[data-project-focus-pill] [data-pf-count="${which}"]`);
    await expect(count("waiting")).toHaveText("2");
    await expect(count("idle")).toHaveText("6");
    await expect(count("working")).toHaveCount(0);

    for (const { id, pill, color } of LOOKS) {
      if (!pill) continue;
      await test.step(pill, async () => {
        await openTask(id);
        const chrome = recordCard(page).locator("[data-record-chrome]");
        await expect(chrome.locator("[data-record-status]")).toHaveText(pill);
        expect((await drawn(chrome.locator("[data-task-mark]"))).color).toBe(
          await colorOf(page, color),
        );
      });
    }
  } finally {
    await app.close();
  }
});
