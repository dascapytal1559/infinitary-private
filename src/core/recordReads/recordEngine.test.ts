import { afterEach, describe, expect, it, vi } from "vitest";
import { freshDatabase, rowsRead } from "../../../tests/helpers/database";
import { AT, FINISHED, GROK } from "../../../tests/helpers/placedWorkRecord";
import { tableRowsRead } from "../../../tests/helpers/tableRowsRead";
import { CardStore } from "../storage/cardStore";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { TaskEventStore } from "../storage/taskEventStore";
import { selectTasks } from "../storage/taskSelection";
import { UsageStore } from "../storage/usageStore";
import { seedTask } from "../tasks/seedTask";
import { queryTasks, queryTasksAsync } from "../tasks/taskQuery";
import { TaskService } from "../tasks/taskService";
import type { RecordParent } from "./protocol";
import { RecordReadEngine } from "./recordEngine";

afterEach(() => vi.restoreAllMocks());

describe("finding A: matching task rows only", () => {
  it("selects matching metadata in SQLite and loads only the requested page through the task owner", async () => {
    const db = freshDatabase();
    try {
      const tasks = new TaskService({ db, now: () => AT });
      tasks.create({
        id: "note",
        title: "What’s new in Infinitary",
        goal: "Review the “Later” group",
        prompt: "Read the release notes",
        repoId: null,
      });
      tasks.create({
        id: "other",
        title: "Review session frictions",
        goal: "Keep the window responsive",
        prompt: "Review yesterday",
        repoId: null,
      });
      const list = vi.spyOn(tasks, "list").mockImplementation(() => {
        throw new Error("search must not load the task list");
      });
      const getMany = vi.spyOn(tasks, "getMany");
      const reach = {
        select: async (input: Parameters<typeof selectTasks>[1]) => selectTasks(db, input),
      };
      const found = await queryTasksAsync(
        tasks,
        { text: '"later"', status: "live", limit: 1 },
        undefined,
        undefined,
        undefined,
        reach,
      );
      expect(found.rows.map((record) => record.task_id)).toEqual(["note"]);
      expect(found.total).toBe(1);
      expect(getMany).toHaveBeenCalledWith(["note"]);
      expect(list).not.toHaveBeenCalled();
      // The word index as the record process's writer holds it once caught up.
      tasks.searchIndex?.catchUpAll();
      let selection: ReturnType<typeof selectTasks> | undefined;
      const read = rowsRead(db, () => {
        selection = selectTasks(db, { text: "what's new", limit: 1, skip: 0 });
      });
      expect(selection).toEqual({ ids: ["note"], total: 1, matches: { note: { in: "title" } } });
      // The matching row; the word search finding the same row once for each of
      // its two phrases, "what s" and "new", and dropping it as already found;
      // then its title and goal again to name where it matched (INF-8383).
      expect(read).toBe(4);
      const page = await queryTasksAsync(
        tasks,
        { limit: 1, snapshot: true },
        undefined,
        undefined,
        undefined,
        reach,
      );
      expect(page.order).toHaveLength(2);
      const last = await queryTasksAsync(
        tasks,
        { limit: 1, skip: 1 },
        undefined,
        undefined,
        undefined,
        reach,
      );
      expect(last.total).toBe(page.total);
      expect(last.rows[0]?.task_id).not.toBe(page.rows[0]?.task_id);
      expect(
        (
          await queryTasksAsync(
            tasks,
            { parent: "missing" },
            undefined,
            undefined,
            undefined,
            reach,
          )
        ).total,
      ).toBe(0);
    } finally {
      db.close();
    }
  });
});

// INF-17246: a by-key read of a task no one opened lately waited on the disk
// for each of its rows on the main thread, 302 ms in a lab copy of the
// captain's record, so the record process reads those rows first.
describe("a task's rows read ahead of its by-key read", () => {
  it("reads every event and card row the by-key read goes on to read, with the report its brief names and the notes of an earlier attempt", () => {
    const db = freshDatabase();
    try {
      const tasks = new TaskService({ db, now: () => AT });
      const cards = new CardStore(db);
      seedTask(tasks, { id: "plan", title: "Open the harbour", status: "running" });
      seedTask(tasks, { id: "survey", title: "Survey the bar", status: "running" });
      const survey = `${"East quay 4.2 m. ".repeat(60)}The bar carries 2.9 m.`;
      tasks.turns.recordReport("survey", { text: survey });
      const reported = tasks.reportEntries("survey").at(-1);
      if (!reported) throw new Error("the survey gave no report");
      seedTask(tasks, {
        id: "harbour",
        title: "Chart the harbour",
        parentId: "plan",
        status: "running",
      });
      tasks.graph.link("harbour", "survey", "discovered-from", "host");
      // An attempt this task replaced: the read searches its notes for the line that started this one.
      seedTask(tasks, { id: "attempt", title: "Chart the harbour", status: "cancelled" });
      tasks.graph.link("attempt", "harbour", "replaced-by", "host");
      tasks.recordBrief("harbour", [
        "Chart from this survey. ",
        { taskId: "survey", eventId: reported.eventId, text: survey },
      ]);
      for (const id of ["plan", "survey", "attempt", "harbour"]) {
        tasks.note(id, "The computer slept.", { news: true });
        tasks.noteProgress(id, "Sounded the east quay.");
      }
      cards.upsert({
        id: "card-harbour",
        taskId: "harbour",
        author: "crewmate",
        priority: 1,
        title: "Which datum",
        meta: "",
        body: "<p>Mean or lowest low water.</p>",
        actions: [{ id: "lowest", label: "Lowest", default: true }],
        status: "ready",
        createdAt: AT,
      });
      cards.resolve("card-harbour", "lowest");

      const engine = new RecordReadEngine(db);
      const warm = () =>
        engine.batch([{ id: 1, request: { kind: "warmTask", input: { taskId: "harbour" } } }]);
      const row = () =>
        queryTasks(
          tasks,
          { key: "harbour" },
          undefined,
          (taskId) => cards.newestForTask(taskId)?.body,
          (taskId) => cards.resolvedSince(0, 1, () => true, taskId)[0],
        ).rows[0];
      const searched = vi.spyOn(TaskEventStore.prototype, "hasNoteWith");
      for (const table of ["task_events", "cards"]) {
        const ahead = tableRowsRead(table, warm);
        expect(ahead.answer).toEqual([{ type: "answer", id: 1, answer: { warmed: true } }]);
        // The reads ahead answer plain columns, a table's id first.
        const held = ahead.rows.map((columns) => (columns as unknown as unknown[])[0]);
        const read = tableRowsRead(table, row);
        expect(read.answer?.brief).toContain(survey);
        const wanted = read.rows.flatMap((found) => ("id" in found ? [found.id] : []));
        expect(wanted).toContain(table === "cards" ? "card-harbour" : reported.eventId);
        expect(held).toEqual(expect.arrayContaining(wanted));
        if (table !== "task_events") continue;
        const attempts = searched.mock.calls.map(([taskId]) => taskId);
        expect(attempts).toContain("attempt");
        for (const id of attempts) {
          const notes = tasks.timeline(id).filter((event) => event.kind === "note");
          expect(notes).not.toHaveLength(0);
          expect(held).toEqual(expect.arrayContaining(notes.map((event) => event.id)));
        }
      }
    } finally {
      db.close();
    }
  });
});
