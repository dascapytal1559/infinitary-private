import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { bodyIn, frameIn } from "./frames";
import { launchApp } from "./launch";
import { expectRecordBody, hideRecord, pressRow, recordCard, recordTab } from "./rails";

/** The top edge of each part of Info that is drawn, in the order named. */
async function tops(parts: Locator[]): Promise<number[]> {
  const found: number[] = [];
  for (const part of parts) found.push((await part.boundingBox())?.y ?? Number.NaN);
  return found;
}

const ascending = (values: number[]) => [...values].sort((a, b) => a - b);

// INF-1174: "I would want to see on the Mac mini move task record the priorities, the three
// priorities we agreed on" - and the plan's waiting_box (the row) and failure_place (above).
test("a task's record draws its direction first and its waits after Progress", async () => {
  const userDataDir = scratchDir("infinitary-record-direction-");
  const db = openDatabase(userDataDir);
  const tasks = new TaskService({ db, strict: true });
  const cards = new CardStore(db);
  const now = Date.now();
  // A workspace keeps boot recovery from putting started work back in the Backlog.
  const task = (id: string, title: string, rest: Partial<Parameters<typeof seedTask>[1]> = {}) => {
    const worktreeDir = join(userDataDir, "worktrees", id);
    mkdirSync(worktreeDir, { recursive: true });
    const createdAt = now - 86_400_000;
    return seedTask(tasks, { id, title, status: "idle", createdAt, worktreeDir, ...rest });
  };
  const files = task("files", "Move the shared files", {
    status: "queued",
    startPolicy: "on-request",
  });
  const note = (id: string, taskId: string, title: string) => {
    cards.upsert({
      id,
      taskId,
      author: "crewmate",
      priority: 50,
      title,
      meta: "crewmate 1",
      body: `<p>${title}: services first, then development work.</p>`,
      actions: [],
      status: "ready",
      createdAt: now - 3_600_000,
    });
    cards.resolve(id, "close");
  };
  const point = (taskId: string, direction: string | null) =>
    tasks.noteProgress(taskId, "Noted the direction.", "crewmate", undefined, { direction });

  task("none", "No direction");
  task("one", "One direction", { blockedBy: ["files"] });
  tasks.placement.setGate("one", {
    kind: "at-time",
    until: now + 4 * 86_400_000,
    reason: "after the weekend run",
  });
  note("one-note", "one", "The two Macs, as agreed");
  point("one", "one-note");
  tasks.noteProgress("one", "Listed what moves.", "crewmate", [
    { label: "List what moves", short: "List", state: "done" },
    { label: "Move the services", short: "Services", state: "current" },
  ]);
  task("held", "Held only");
  tasks.placement.setGate("held", {
    kind: "at-time",
    until: now + 4 * 86_400_000,
    reason: "after the weekend run",
  });
  task("replaced", "Replaced direction");
  note("old-note", "replaced", "The first split");
  note("new-note", "replaced", "The second split");
  point("replaced", "old-note");
  point("replaced", "new-note");
  task("taken", "Direction taken away");
  note("taken-note", "taken", "Withdrawn split");
  point("taken", "taken-note");
  point("taken", null);
  task("unstarted", "Not started yet", { status: "queued", blockedBy: ["files"] });
  task("failed", "Copy the library", { status: "interrupted", blockedBy: ["files"] });
  note("failed-note", "failed", "Copy order");
  point("failed", "failed-note");

  const launched = await launchApp({ userDataDir });
  try {
    const { page } = launched;
    const card = recordCard(page);
    const direction = card.locator("[data-record-direction]");
    const waits = card.locator('[data-record-row="waits"]');
    const attention = card.locator("[data-record-attention]");
    const open = async (id: string) => {
      if (await card.count()) {
        await hideRecord(page).click();
        await expect(card).toHaveCount(0);
      }
      await pressRow(page, tasks.get(id)?.key ?? "");
      await expect(card).toHaveAttribute("data-task-record", id);
      await expectRecordBody(page);
    };

    await open("none");
    await expect(direction).toHaveCount(0);

    await open("one");
    // e2e-typed-words: the note's own words, seeded above
    await expect(direction).toContainText("The two Macs, as agreed");
    // e2e-typed-words: the note's own words, seeded above
    await expect(
      bodyIn(direction).getByText("services first, then development work"),
    ).toBeVisible();
    // A started wait is the row's alone: its task and the hold's reason, and no box.
    await expect(attention).toHaveCount(0);
    await expect(waits).toContainText(files.key ?? "");
    // e2e-typed-words: the hold's reason, seeded above
    await expect(waits).toContainText("after the weekend run");
    // The plan's waiting_box: the pill's reason names the wait in short.
    await expect(card.locator("[data-record-status-reason]")).toHaveText(`Waiting on ${files.key}`);
    const order = await tops([direction, card.locator("[data-task-plan-list]"), waits]);
    expect(order).toEqual(ascending(order));
    await direction.locator("summary").click();
    await expect(frameIn(direction)).toBeHidden();
    // The fold lasts for the visit: another tab keeps it, and closing the record ends it.
    await recordTab(page, "cards").click();
    await recordTab(page, "info").click();
    await expect(direction.locator("details")).not.toHaveAttribute("open");
    await open("none");
    await open("one");
    await expect(direction.locator("details")).toHaveAttribute("open");

    // A long reason beside the pill leaves the task's key in the header.
    await open("held");
    await expect(card.locator("[data-record-status-reason]")).not.toBeEmpty();
    await expect(card.locator("[data-record-key]")).toBeVisible();

    await open("replaced");
    // e2e-typed-words: the note's own words, seeded above
    await expect(direction).toContainText("The second split");
    // e2e-typed-words: the note's own words, seeded above
    await expect(direction).not.toContainText("The first split");

    await open("taken");
    await expect(direction).toHaveCount(0);

    await open("unstarted");
    await expect(attention).toContainText(files.key ?? "");
    await expect(waits).toContainText(files.key ?? "");

    await open("failed");
    await expect(attention).toHaveAttribute("data-danger", "");
    const failure = await tops([attention, direction]);
    expect(failure).toEqual(ascending(failure));
  } finally {
    await launched.close();
    db.close();
  }
});
