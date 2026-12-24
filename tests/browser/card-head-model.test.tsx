import { type Card, cardSchema } from "@shared/cards";
import type { TaskBoard, TaskView } from "@shared/tasks";
import { expect, test } from "vitest";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { inShown, showCard } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * The captain's design for a card head (INF-881): "we need to make task model
 * always up to date, so if switch happens that should update", and on the
 * timestamp line "add a model chip if card was drawn by a different model to
 * task". The card is written once; only the task's model moves.
 */

const TITLE = "Retry a failed export once";
const WRITER = { model: "Claude Sonnet 5.6", modelId: "anthropic/claude-sonnet-5-6" };
const RUNS = { model: "anthropic/claude-opus-5-6", modelLabel: "Claude Opus 5.6" };

const head = () => inShown("[data-card-head] [data-model-chip]").textContent;
const writer = () =>
  document.querySelector('[data-stage-entry="shown"] [data-card-writer]')?.textContent ?? null;

test("a crewmate card's head follows its task's model, and names another writer by the time", async () => {
  const home = subscribed(freshHome());
  const board = home["inf:tasks:board"] as TaskBoard;
  const row: TaskView = {
    id: "retry",
    key: "EXP-1",
    projectId: "exports",
    parentId: null,
    kind: "work",
    title: "Retry failed exports",
    goal: null,
    priority: 2,
    status: "active",
    activity: "idle",
    closedReason: null,
    startPolicy: "when-ready",
    flags: { blocked: false, held: false, needsYou: true, ready: false },
    blockedBy: [],
    blocks: [],
    children: { total: 0, closed: 0 },
    assignee: "crewmate 1",
    ...RUNS,
    tier: null,
    repo: null,
    delivery: null,
    outcomeSummary: null,
    waitingCardId: "retry-card",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    startedAt: Date.now(),
    closedAt: null,
  };
  const card: Card = cardSchema.parse({
    id: "retry-card",
    taskId: row.id,
    author: "crewmate",
    priority: 30,
    title: TITLE,
    meta: row.title,
    ...WRITER,
    writtenAt: Date.now(),
    body: "<p>One retry is enough.</p>",
    actions: [],
    status: "ready",
    createdAt: Date.now(),
  });
  const bridge = fakeBridge({
    ...home,
    "inf:tasks:board": { ...board, tasks: [row] },
    "inf:cards:list": [card],
  });
  bridge.answer("inf:cards:seen-update", { ok: true });
  await openSize();
  await openWindow(bridge);
  await showCard(TITLE);

  await expect.poll(writer).toBe(WRITER.model);
  expect(head()).toBe(RUNS.modelLabel);
  // Never revised, so the line holds the writer and when it wrote.
  expect(inShown("[data-card-revised]").textContent).toMatch(/^Claude Sonnet 5\.6\d{1,2}:\d{2}/);

  bridge.push("inf:tasks:delta", {
    baseSeq: board.seq,
    seq: board.seq + 1,
    at: Date.now(),
    upserts: [{ ...row, model: WRITER.modelId, modelLabel: WRITER.model }],
    removed: [],
    projects: board.projects,
    links: { added: [], removed: [] },
  });
  await expect.poll(head).toBe(WRITER.model);
  expect(writer()).toBeNull();
  expect(document.querySelector('[data-stage-entry="shown"] [data-card-revised]')).toBeNull();
});
