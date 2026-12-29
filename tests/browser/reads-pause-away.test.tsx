import type { Card } from "@shared/cards";
import { expect, test } from "vitest";
import { appReadExecutor } from "../../src/renderer/src/plugins/reads/appExecutor";
import { fakeBridge } from "./bridge";
import { firstmateIdle } from "./crew";
import { freshHome, subscribed } from "./freshHome";
import { shownEntry } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Intent: INF-1180 / INF-1373 - live reads in ReadExecutor pause while the
 * window is hidden, the display sleeps, or the screen is locked, flush stale
 * reads once immediately on return so panels are up to date, and never gate
 * card/notification pushes arriving while away.
 */

function pageHidden(hidden: boolean): void {
  if (hidden) Object.defineProperty(document, "hidden", { value: true, configurable: true });
  else Reflect.deleteProperty(document, "hidden");
  document.dispatchEvent(new Event("visibilitychange"));
}

const AWAY_CARD: Card = {
  id: "away-card-1",
  author: "firstmate",
  meta: "firstmate",
  priority: 50,
  title: "Nightly check finished",
  body: "<p>All checks passed while you were away.</p>",
  status: "ready",
  createdAt: 1,
  actions: [],
};

test("live reads pause on window hide and presence away (sleep or lock), flush once on return, and keep card pushes ungated", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  bridge.answer("inf:window:idle", { seconds: 0 });
  bridge.answer("inf:cards:thread", () => ({ cardId: AWAY_CARD.id, messages: [] }));
  let sqlVersion = 1;
  let sqlReads = 0;
  bridge.answer("inf:sql:query", () => {
    sqlReads += 1;
    return {
      columns: ["version"],
      rows: [{ version: sqlVersion }],
      truncated: false,
      elapsedMs: 1,
    };
  });
  let repoReads = 0;
  bridge.answer("inf:repos:list", () => {
    repoReads += 1;
    return [];
  });

  await openSize();
  await openWindow(bridge);
  await firstmateIdle();

  const sqlValues: number[] = [];
  const stopSql = appReadExecutor().subscribe(
    "sql",
    { sql: "SELECT version FROM v_tasks_v1" },
    {
      onValue: (value) => {
        const row = (value as { rows: { version: number }[] }).rows[0];
        if (row) sqlValues.push(row.version);
      },
      onError: () => {},
    },
    { sql: ["v_tasks_v1"] },
  );
  const stopRepos = appReadExecutor().subscribe(
    "repos.list",
    {},
    { onValue: () => {}, onError: () => {} },
  );

  const taskEvent = (taskId: string, key: string, text: string, at: number) => ({
    type: "task_event" as const,
    taskId,
    key,
    kind: "progress",
    text,
    at,
    feed: false,
  });

  try {
    await expect.poll(() => sqlValues).toEqual([1]);
    await expect.poll(() => repoReads).toBeGreaterThanOrEqual(1);
    const reposBefore = repoReads;

    // 1. Window hidden (minimized, covered, or another Space): reads pause and flush once on return.
    pageHidden(true);
    sqlVersion = 2;
    bridge.push("inf:events", [
      taskEvent("t1", "INF-1", "Step 1", 100),
      taskEvent("t2", "INF-2", "Step 2", 200),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(sqlReads, "no SQL reads while window is hidden").toBe(1);
    expect(sqlValues).toEqual([1]);

    pageHidden(false);
    await expect.poll(() => sqlValues).toEqual([1, 2]);
    expect(sqlReads, "single flush read on unhide").toBe(2);
    expect(repoReads, "unchanged read did not re-run on unhide").toBe(reposBefore);

    // 2. Display sleep or screen lock (presence away): reads pause; card pushes still land ungated.
    bridge.push("inf:window:presence", { away: true, watched: true });
    sqlVersion = 3;
    bridge.push("inf:events", [taskEvent("t3", "INF-3", "Step 3", 300)]);
    bridge.push("inf:cards", [AWAY_CARD]);
    await expect.poll(() => shownEntry()).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(sqlReads, "no SQL reads while away (sleep or lock)").toBe(2);

    // 3. Overlapping hide and away: unhiding while still locked keeps reads paused.
    pageHidden(true);
    pageHidden(false);
    sqlVersion = 4;
    bridge.push("inf:events", [taskEvent("t4", "INF-4", "Step 4", 400)]);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(sqlReads, "no SQL reads after unhide while still away").toBe(2);

    // 4. Return (unlock/wake): stale read flushes once immediately with the newest data.
    bridge.push("inf:window:presence", { away: false, watched: true });
    await expect.poll(() => sqlValues).toEqual([1, 2, 4]);
    expect(sqlReads, "single flush read on return from away").toBe(3);
    expect(repoReads, "unchanged read did not re-run on return").toBe(reposBefore);
  } finally {
    pageHidden(false);
    bridge.push("inf:window:presence", { away: false, watched: true });
    stopSql();
    stopRepos();
  }
}, 30_000);
