/**
 * A move's rules (INF-8221's approved plan, the project-file-rules part:
 * a repository joining a project, by adding or a move, brings its rules
 * turned off; docs/project-files.md, "Projects and moves"). The move runs
 * through the real Scheduler; the registry and task record answer the move.
 */
import { describe, expect, it } from "vitest";
import { Scheduler } from "../orchestrator/scheduler";
import { openInMemoryDatabase } from "../storage/db";
import type { ProjectRecord } from "../storage/projectStore";
import { ScheduleStore } from "../storage/scheduleStore";
import { type RepositoryMove, STALE_MOVE_CARD } from "../workspace/repositoryMove";
import { moveRepositories, previewMove } from "./repositoryMove";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const SEA = { id: "project-sea", key: "SEA", name: "Sea" };

function moving(empties: boolean) {
  const scheduler = new Scheduler({
    store: new ScheduleStore(openInMemoryDatabase()),
    notify: () => null,
    broadcastEvent: () => {},
    now: () => NOW,
  });
  const rule = scheduler.adoptFileRule(
    { repoId: "repo-harbour", key: "outside-intake", commit: "a".repeat(40) },
    {
      name: "Outside intake",
      spec: { kind: "every", minutes: 60 },
      prompt: "Reply to each reporter.",
    },
    "project-docks",
  );
  scheduler.update(rule.id, {}, { enable: true });
  const app = scheduler.create(
    { kind: "every", minutes: 60 },
    "Sum up the docks.",
    true,
    "Docks summary",
    "project-docks",
  );
  const move: RepositoryMove = {
    repos: [{ id: "repo-harbour", name: "harbour", from: "project-docks" }],
    sources: [{ id: "project-docks", key: "DOCK", name: "Docks", empties }],
    target: { kind: "existing", ...SEA },
  };
  const services = {
    scheduler,
    repos: { planMove: () => move, applyMove: () => SEA as ProjectRecord, namesMoved: () => {} },
    tasks: {
      tasksJoining: () => [],
      joinWithRepositories: (_move: unknown, _by: unknown, rows: () => unknown) => {
        rows();
        return 0;
      },
    },
  } as unknown as Parameters<typeof moveRepositories>[0];
  return { services, scheduler, rule, app };
}

describe("moving a repository with rules in its files", () => {
  for (const empties of [false, true])
    it(`brings its rules to the new project turned off${empties ? ", when the move empties its project" : ""}`, () => {
      const { services, scheduler, rule, app } = moving(empties);
      moveRepositories(services, ["repo-harbour"], SEA.id);
      expect(scheduler.rule(rule.id)).toMatchObject({
        projectId: SEA.id,
        state: "draft",
        captainRequested: false,
        revision: rule.revision,
      });
      expect(scheduler.rule(app.id)).toMatchObject({
        projectId: empties ? SEA.id : "project-docks",
        state: "enabled",
      });
    });
});

// INF-486's approved plan, "No yes changes unnoticed": the move the person
// pressed carries what its question showed, down to each direction's wording,
// which `ProjectGroups.previewMove`'s digest names.
it("moves nothing once a group's direction reads differently from the one shown", () => {
  const { services, scheduler, rule } = moving(false);
  const reads = (digest: string) =>
    Object.assign(services, {
      projectGroups: {
        previewMove: () => ({
          shifts: [
            {
              project: { id: "repo-harbour", name: "harbour" },
              shift: "stops",
              rules: [{ id: "deploy", title: "Deploy on green" }],
            },
          ],
          digest,
        }),
      },
    });
  reads("as shown");
  const { digest } = previewMove(services, ["repo-harbour"], SEA.id);
  const move = () => moveRepositories(services, ["repo-harbour"], SEA.id, digest);

  reads("reworded");
  expect(move).toThrow(STALE_MOVE_CARD);
  expect(scheduler.rule(rule.id)?.projectId).toBe("project-docks");
  reads("as shown");
  expect(move().project.key).toBe("SEA");
});
