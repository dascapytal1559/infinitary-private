import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { hostEnv } from "../../src/core/hostEnv";
import { armWatch } from "../../src/core/orchestrator/checkWatch";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask, type TaskSeed } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import type { Card } from "../../src/shared/cards";
import type { NowGroup } from "../../src/shared/nowPanel";
import type { WorkShape } from "../../src/shared/routingPolicy";
import type { TaskStage } from "../../src/shared/taskStage";
import { scratchDir } from "../helpers/scratchDirs";
import { seedDelivery } from "../helpers/taskDelivery";
import { crewmateView } from "./crewmateTab";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { regionShot } from "./pictures";
import { seedHostedOrigins, seedProject } from "./projectSeed";
import { dockFrameElement, expandDock, nowFrame, nowRow, openGroup, recordCard } from "./rails";
import { minimizeForLegacyView } from "./stack";
import { showTabByKeys } from "./taskBrowser";
import { setThemeViaSettings } from "./theme";
import { focusOn } from "./windowKeys";

/**
 * INF-1395's approved plan, part stage-marks-app: a task's mark is drawn as the stage it stands
 * at, its color says who it is with, and the record's pill names the stage before the status.
 * Each stage's exact lines are `TaskStatusMark.test.tsx`'s. The orange here is a task the first
 * mate works on, which needs no running turn; a crewmate's own turn is `task-crewmate.spec.ts`'s.
 */

const ANSWER: WorkShape = {
  kind: "research",
  kind_source: "classifier:test",
  deliverable: "answer",
};
const CHANGE: WorkShape = {
  kind: "implement",
  kind_source: "classifier:test",
  deliverable: "change",
};
const WHICH_CHART = "Which chart should the plan follow?";
const PUT_ASIDE = "Which harbour comes first?";

type Look = {
  id: string;
  title: string;
  /** The record pill's words. */
  pill: string;
  stage: TaskStage;
  color: "--accent" | "--warn" | "--fg-2" | "--fg-3";
  /** Whether the thin ring stands outside the shape. */
  ringed?: true;
  /** Where the Tasks panel lists it, which never lists a dropped one. */
  group?: NowGroup;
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
    pill: "Plan\u2003Idle",
    stage: "plan",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "asks",
    title: "Plan the harbour chart",
    pill: "Plan\u2003Waiting on you",
    stage: "plan",
    color: "--accent",
    ringed: true,
    group: "waiting",
  },
  {
    id: "build",
    title: "Draw the harbour map",
    pill: "Build\u2003Idle",
    stage: "build",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "aside",
    title: "Sound the inner basin",
    pill: "Build\u2003Waiting on you",
    stage: "build",
    color: "--accent",
    group: "waiting",
  },
  {
    id: "stopped",
    title: "Print the pilot book",
    pill: "Build\u2003Interrupted",
    stage: "build",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "timer",
    title: "Read the tide gauge",
    pill: "Build\u2003Working",
    stage: "build",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "checks",
    title: "Check the harbour map",
    pill: "Check\u2003Working",
    stage: "check",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "again",
    title: "Fix the depth labels",
    pill: "Check\u2003Idle",
    stage: "check",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "done",
    title: "Publish the sea chart",
    pill: "Shipped\u2003Done",
    stage: "shipped",
    color: "--fg-2",
    group: "landed",
  },
  {
    id: "watched",
    title: "Print the tide tables",
    pill: "Check\u2003Idle",
    stage: "check",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "guided",
    title: "Name the new channel",
    pill: "Build\u2003Working",
    stage: "build",
    color: "--fg-2",
    group: "working",
  },
  {
    id: "pilot",
    title: "Book the pilot boat",
    pill: "Build\u2003Working",
    stage: "build",
    color: "--warn",
    group: "working",
  },
  {
    id: "fleet",
    title: "Ready the harbour fleet",
    pill: "In backlog\u2003Working",
    stage: "backlog",
    color: "--warn",
    group: "working",
  },
  {
    id: "wreck",
    title: "Raise the old wreck",
    pill: "Dropped",
    stage: "dropped",
    color: "--fg-2",
  },
];

/** What each stage looks like: its line, and how many quarters of it are filled, clockwise from twelve. */
const SHAPES: Record<TaskStage, { line: "dashed" | "ring" | "disc" | "cross"; quarters: number }> =
  {
    backlog: { line: "dashed", quarters: 0 },
    plan: { line: "ring", quarters: 0 },
    start: { line: "ring", quarters: 1 },
    build: { line: "ring", quarters: 2 },
    check: { line: "ring", quarters: 3 },
    shipped: { line: "disc", quarters: 4 },
    dropped: { line: "cross", quarters: 0 },
  };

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
  const started = (id: string, status: "idle" | "interrupted", more: Partial<TaskSeed> = {}) => {
    const worktreeDir = join(userDataDir, "worktrees", id);
    const head = repository(worktreeDir);
    seedTask(tasks, {
      id,
      title: title(id),
      repoId: "harbour",
      status,
      worktreeDir,
      ...more,
    });
    return head;
  };
  const asks = (taskId: string, words: string, more: Partial<Card> = {}) =>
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
      ...more,
    });

  const waiting = (id: string, seed: Partial<TaskSeed>) =>
    seedTask(tasks, { id, title: title(id), repoId: "harbour", status: "queued", ...seed });
  waiting("later", { startPolicy: "on-request" });
  waiting("next", { gate: { kind: "at-time", until: now + 30 * 24 * 60 * 60_000 } });
  // In the backlog, with a card up: it stands at its real stage while it asks.
  waiting("asks", { startPolicy: "on-request", shape: ANSWER });
  asks("asks", WHICH_CHART);

  started("plan", "idle", { shape: ANSWER });
  started("build", "idle");
  // A part of the harbour map, so that record lists it with its own mark.
  started("aside", "idle", { parentId: "build" });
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
  // A workflow run it watched has ended, and leaves no line of its own.
  started("watched", "idle");
  seedDelivery(tasks, "watched", { runWatches: [], ownRuns: [42] });
  // The person's reply on its card waits for its crewmate, with no turn running.
  started("guided", "idle");
  asks("guided", "Which name should the channel take?", { awaiting: "answer" });
  waiting("fleet", { startPolicy: "on-request" });
  waiting("pilot", { parentId: "fleet", shape: { ...CHANGE, doer: "firstmate" } });
  tasks.starts.handToFirstmate("pilot", "captain");
  started("wreck", "idle", { parentId: "build" });
  tasks.close("wreck", { status: "dropped", reason: "cancelled", actor: "captain" });
  db.close();
  return userDataDir;
}

/**
 * What a mark draws: its line and the quarters its shapes fill, the color it paints, and whether
 * a ring stands outside it. Each quarter is asked of the drawn shapes at a point of the 16-unit
 * box, so a mark that only names its stage does not pass.
 */
function drawn(mark: Locator) {
  return mark.evaluate((svg) => {
    const shapes = [...svg.querySelectorAll<SVGGeometryElement>("circle, path")].filter(
      (shape) => !shape.hasAttribute("data-task-ring"),
    );
    const painted = (shape: Element, paint: "fill" | "stroke") =>
      getComputedStyle(shape)[paint] !== "none";
    const filled = (x: number, y: number) =>
      shapes.some((shape) => painted(shape, "fill") && shape.isPointInFill(new DOMPoint(x, y)));
    const outline = shapes.find((shape) => painted(shape, "stroke"));
    const line = !outline
      ? "disc"
      : outline.tagName === "path"
        ? "cross"
        : getComputedStyle(outline).strokeDasharray === "none"
          ? "ring"
          : "dashed";
    const quarters = [filled(11, 5), filled(11, 11), filled(5, 11), filled(5, 5)];
    return {
      line,
      // Counted only from twelve o'clock on, so a quarter filled out of turn reads as none.
      quarters:
        quarters.lastIndexOf(true) + 1 === quarters.filter(Boolean).length
          ? quarters.filter(Boolean).length
          : -1,
      color: getComputedStyle(svg).color,
      ringed: svg.querySelector("[data-task-ring]") !== null,
    };
  });
}

/** What a look's mark draws, on every surface. */
const lookOf = async (page: Page, { stage, ringed, color }: Look) => ({
  ...SHAPES[stage],
  ringed: ringed === true,
  color: await colorOf(page, color),
});

/** Opens a task's record as a panel's Open record does, so a card put aside stays where it is. */
async function openTask(page: Page, id: string): Promise<void> {
  await expandDock(page, "now");
  await focusOn(dockFrameElement(page, "now"));
  await nowFrame(page)
    .locator("body")
    .evaluate(
      (_body, taskId) =>
        (
          window as unknown as { inf: { action: (id: string, value: unknown) => Promise<unknown> } }
        ).inf.action("point.openRecord", { taskId }),
      id,
    );
  await expect(recordCard(page)).toHaveAttribute("data-task-record", id);
  await expect(recordCard(page)).toHaveCSS("opacity", "1");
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
    for (const group of new Set(LOOKS.map((look) => look.group)))
      if (group) await openGroup(page, group);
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
          await openTask(page, look.id);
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
      if (!look.group) continue;
      await test.step(`${look.id} in the list`, async () => {
        const mark = nowRow(page, keyOf(look.id)).locator("[data-task-mark]");
        expect(await drawn(mark)).toEqual(await lookOf(page, look));
      });
    }
    await test.step("the top bar's counts", async () => {
      const pill = page.locator("[data-project-focus-pill]");
      // The parent counts as itself, in the backlog, and its working part as working.
      for (const [which, tasks, token] of [
        ["waiting", "2", "--accent"],
        ["working", "1", "--warn"],
        ["idle", "8", "--fg-2"],
      ] as const) {
        const count = pill.locator(`[data-pf-count="${which}"]`);
        await expect(count).toHaveText(tasks);
        await expect(count.locator("[data-pf-mark] circle").first()).toHaveCSS(
          "fill",
          await colorOf(page, token),
        );
      }
    });

    for (const look of LOOKS) {
      await test.step(`${look.id}'s record: ${look.pill}`, async () => {
        await openTask(page, look.id);
        const chrome = recordCard(page).locator("[data-record-chrome]");
        await expect(chrome.locator("[data-record-status]")).toHaveText(look.pill);
        expect(await drawn(chrome.locator("[data-task-mark]"))).toEqual(await lookOf(page, look));
      });
    }
    await test.step("the parts a record lists", async () => {
      for (const [parent, parts] of [
        ["build", ["aside", "wreck"]],
        ["fleet", ["pilot"]],
      ] as const) {
        await openTask(page, parent);
        for (const id of parts) {
          const part = recordCard(page).locator(`[data-record-part="${keyOf(id)}"]`);
          const look = LOOKS.find((each) => each.id === id) as Look;
          expect(await drawn(part.locator("[data-task-mark]"))).toEqual(await lookOf(page, look));
        }
      }
    });
    for (const look of LOOKS) {
      if (look.id !== "aside" && look.id !== "build") continue;
      await test.step(`${look.id}'s Crewmate line`, async () => {
        await openTask(page, look.id);
        await showTabByKeys(page, "crewmate");
        const line = crewmateView(page, look.id).locator("[data-crew-status] [data-task-mark]");
        expect(await drawn(line)).toEqual(await lookOf(page, look));
      });
    }
  } finally {
    await app.close();
  }
});
