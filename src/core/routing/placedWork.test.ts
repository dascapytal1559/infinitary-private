import { AUTOMATIC_COMPUTER } from "@shared/placement";
import type { QuotaProviderView } from "@shared/quota";
import type { RepoView } from "@shared/repos";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computerSelectors } from "../../../tests/helpers/accountSelectors";
import { fakeCrewmate, setup } from "../../../tests/helpers/crewHarness";
import { freshDatabase } from "../../../tests/helpers/database";
import { AT, CODEX, GROK, row, snapshot } from "../../../tests/helpers/placedWorkRecord";
import { watchStatements } from "../../../tests/helpers/statementRuns";
import { AccountSelectors, SelectionMarks } from "../computers/accountChoice";
import { AutomaticPlacement } from "../placed/automaticPlacement";
import { ComputerResourceFeed } from "../placed/computerResourceFeed";
import { ComputerResources } from "../placed/computerResources";
import type { WorkDevices } from "../placed/workDevices";
import { buildModelsCatalog, effectiveFromProvider } from "../quota/catalog";
import type { QuotaService } from "../quota/quotaService";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { AccountSelector } from "./accountRouter";
import { PlacedWorkScores } from "./placedWork";
import { Router } from "./router";

/** The recorded readings were taken a minute before the starts they rank. */
const READ_AT = AT - 60_000;
const read = (...of: Parameters<typeof row>): QuotaProviderView => ({
  ...row(...of),
  measuredAt: READ_AT,
});
const OPUS = { provider: "anthropic-claude", id: "claude-opus-5-6", name: "Opus" };
const FABLE = { provider: "anthropic-claude", id: "claude-fable-5-2", name: "Fable" };
const DAY = 86_400_000;

/** One Claude account's reading: the week, the week's own Fable window and the five hours, as given. */
function claude(
  accountId: string,
  left: { week: number; days: number; fable?: number; session?: number; sessionUntriggered?: true },
  account = `${accountId}@example.com`,
): QuotaProviderView {
  const week = { windowSeconds: 604_800, resetsAtMs: AT + left.days * DAY };
  return {
    ...read("claude", accountId),
    account,
    windows: [
      { id: "seven_day", label: "Weekly", percentRemaining: left.week, ...week },
      ...(left.fable !== undefined
        ? [{ id: "model:fable", label: "Fable", percentRemaining: left.fable, ...week }]
        : []),
      ...(left.session !== undefined
        ? [
            {
              id: "five_hour",
              label: "Session",
              percentRemaining: left.session,
              windowSeconds: 18_000,
              resetsAtMs: AT + 2 * 3_600_000,
            },
          ]
        : []),
      ...(left.sessionUntriggered
        ? [{ id: "five_hour", label: "Session", percentRemaining: 100, windowSeconds: 18_000 }]
        : []),
    ],
  };
}

function world(db = freshDatabase()) {
  const settings = new SettingsStore(db);
  const tasks = new TaskService({ db, now: () => AT });
  const decisions = new DecisionStore(db);
  const scores = new PlacedWorkScores(db);
  const seed = (id: string, status: "queued" | "running" | "idle" = "running", deviceId?: string) =>
    seedTask(tasks, {
      id,
      title: id,
      status,
      ...(deviceId ? { deviceId } : {}),
      createdAt: AT - DAY,
    });
  const route = (id: string, model = GROK, accountId?: string) =>
    decisions.recordRouting({
      taskId: id,
      provider: model.provider,
      model: model.id,
      bucket: "medium",
      served: "medium",
      rule: "R4",
      reasons: [],
      ...(accountId
        ? { facts: { kind: "routing-candidates" as const, candidates: [], accountId } }
        : {}),
    });
  /** A task routed an hour before the readings, now in `status`, bound to `accountId`. */
  const earlier = (
    id: string,
    model: typeof GROK,
    accountId: string,
    status: "running" | "idle" = "running",
    deviceId?: string,
  ) => {
    vi.setSystemTime(READ_AT - 3_600_000);
    seedTask(tasks, {
      id,
      title: id,
      status,
      accountId,
      ...(deviceId ? { deviceId } : {}),
      createdAt: AT - DAY,
    });
    route(id, model, accountId);
    vi.setSystemTime(AT);
  };
  const pointsOn = (reading: QuotaProviderView, placing?: string) =>
    Object.fromEntries(
      scores
        .score(reading, AT, undefined, scores.data([reading]), placing)
        .charge!.windows.map((window) => [window.id, window.points]),
    );
  return { db, settings, tasks, decisions, scores, seed, route, earlier, pointsOn };
}

/** A pool of on, signed-in accounts of one provider, none pinned. */
const poolOf = (providerId: string, ids: readonly string[]) => ({
  list: () => ids.map((id) => ({ id, providerId, label: id, enabled: true })),
  connectedSync: () => true,
  withheldReason: () => undefined,
  pinnedAccount: () => undefined,
  markSelected: () => {},
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(AT);
});
afterEach(() => vi.useRealTimers());

// The person's rule (INF-1254): resting tasks no longer count against an account; ranking sets
// aside a small fixed cost only for unclosed tasks that are running or were placed after the last
// reading, so expiring allowance is used first.
describe("active tasks in the ranking", () => {
  it("scores 18% left with two tasks running and 0.297 days to go at 40", () => {
    const w = world();
    w.earlier("one", OPUS, "c1");
    w.earlier("two", OPUS, "c1");
    const reading = claude("c1", { week: 18, days: 0.297 });
    const scored = w.scores.score(reading, AT, OPUS.id, w.scores.data([reading]));
    // (18 - 2 x 0.5) / (0.297 / 7 x 100) x 10.
    expect(scored.spendPriority).toBeCloseTo(40.07, 2);
    expect(scored.charge).toMatchObject({
      accountId: "c1",
      measuredAt: READ_AT,
      source: "all",
      activeTasks: 2,
      windows: [{ id: "seven_day", points: 1, percentRemaining: 18 }],
    });
    w.db.close();
  });

  it("counts a running task and one placed since the reading, never a resting, closed or being-placed one", () => {
    const w = world();
    const reading = read("grok", "home-grok");
    w.earlier("resting", GROK, "home-grok", "idle");
    expect(w.pointsOn(reading)).toEqual({ weekly: 0 });
    w.earlier("running", GROK, "home-grok");
    expect(w.pointsOn(reading)).toEqual({ weekly: 1 });
    w.seed("just-placed", "queued");
    w.route("just-placed");
    expect(w.pointsOn(reading)).toEqual({ weekly: 2 });
    // The task an account is being picked for has its routing row already.
    expect(w.pointsOn(reading, "just-placed")).toEqual({ weekly: 1 });
    // A reading taken since shows what a queued task has used so far.
    expect(w.pointsOn({ ...reading, measuredAt: AT + 1 })).toEqual({ weekly: 1 });
    w.tasks.close("running", { status: "done", reason: "finished", actor: "host" });
    expect(w.pointsOn(reading)).toEqual({ weekly: 1 });
    w.db.close();
  });

  it.each([
    { model: OPUS, points: { seven_day: 0.5, "model:fable": 0, five_hour: 2 } },
    { model: FABLE, points: { seven_day: 1.5, "model:fable": 4.5, five_hour: 6 } },
  ])("sets aside $model.name's fixed cost on each Claude window", ({ model, points }) => {
    const w = world();
    w.earlier("running", model, "c1");
    expect(w.pointsOn(claude("c1", { week: 60, days: 3, fable: 70, session: 80 }))).toEqual(points);
    w.db.close();
  });

  it.each([
    { provider: "codex", model: CODEX },
    { provider: "grok", model: GROK },
    {
      provider: "antigravity",
      model: { provider: "google-antigravity", id: "gemini-4-neon", name: "Gemini" },
    },
  ])("sets aside one point a task on $provider's week", ({ provider, model }) => {
    const w = world();
    w.earlier("running", model, "account");
    expect(w.pointsOn(read(provider, "account", 60))).toEqual({ weekly: 1 });
    w.db.close();
  });

  it("scores an account 0 once active tasks take all its five hours have left, and never below 0", () => {
    const w = world();
    for (const id of ["one", "two"]) w.earlier(id, OPUS, "c1");
    const score = (left: Parameters<typeof claude>[1]) => {
      const reading = claude("c1", left);
      return w.scores.score(reading, AT, OPUS.id, w.scores.data([reading])).spendPriority;
    };
    expect(score({ week: 60, days: 0.5, session: 5 })).toBeGreaterThan(0);
    expect(score({ week: 60, days: 0.5, session: 4 })).toBe(0);
    expect(score({ week: 60, days: 0.5, session: 1 })).toBe(0);
    expect(score({ week: 0.5, days: 0.5 })).toBe(0);
    w.db.close();
  });

  it("still scores an account whose five hours have not started", () => {
    const w = world();
    w.earlier("running", OPUS, "c1");
    const reading = claude("c1", { week: 18, days: 0.297, sessionUntriggered: true });
    // (18 - 0.5) / (0.297 / 7 x 100) x 10.
    expect(
      w.scores.score(reading, AT, OPUS.id, w.scores.data([reading])).spendPriority,
    ).toBeCloseTo(41.25, 2);
    w.db.close();
  });

  // "Count tasks on both computers by activity running, not status; pool Claude accounts by
  // sign-in, others by provider."
  it("counts work on every computer: Claude's by sign-in, other providers' together", () => {
    const w = world();
    const home = claude("home-one", { week: 60, days: 3 }, "one@example.com");
    const mini = claude("mini-one", { week: 60, days: 3 }, "one@example.com");
    const other = claude("home-two", { week: 60, days: 3 }, "two@example.com");
    w.scores.observe([mini]);
    w.earlier("there", OPUS, "mini-one", "running", "mini");
    w.earlier("here", OPUS, "home-one");
    expect(w.pointsOn(home)).toEqual({ seven_day: 1 });
    expect(w.pointsOn(mini)).toEqual({ seven_day: 1 });
    expect(w.pointsOn(other)).toEqual({ seven_day: 0 });

    // Routed there but not yet bound, its routing names the account by its key at the home.
    w.seed("starting-there", "queued", "mini");
    w.route("starting-there", OPUS, "mini-one@mini");
    expect(w.pointsOn(home)).toEqual({ seven_day: 1.5 });

    w.earlier("grok-there", GROK, "mini-grok", "running", "mini");
    w.earlier("grok-here", GROK, "home-grok");
    expect(w.pointsOn(read("grok", "home-grok"))).toEqual({ weekly: 2 });
    expect(w.pointsOn(read("grok", "mini-grok"))).toEqual({ weekly: 2 });
    w.db.close();
  });

  // INF-438's burst of twelve starts, replayed past the point where Grok's week gives out.
  it("replays a burst through Router commits: Grok's expiring week first, then Codex; the raw meter is unchanged", () => {
    const w = world();
    const rows = [read(), read("codex", "mini-codex", 84)];
    const catalog = buildModelsCatalog([GROK, CODEX], rows, new Date(AT).toISOString(), AT);
    const router = new Router({
      settings: w.settings,
      decisions: w.decisions,
      placedWork: w.scores,
      quota: { latestModels: () => catalog, latest: () => snapshot(AT, rows) } as QuotaService,
      availableModels: () => [GROK, CODEX],
    });
    const picked = Array.from({ length: 18 }, (_, index) => {
      const id = `audit-${index}`;
      w.seed(id);
      return router.decide(
        id,
        "Build the accepted audit piece",
        { kind: "implement", basis: "plan", basis_verified: true },
        { placed: w.scores.data(rows) },
      ).choice?.provider;
    });
    // Grok's 33.9 hours are 20.2% of its week and weigh 6.71, so each point is
    // worth 0.333; Codex's 84% over 87.5% weighs 1.17 and scores 1.13. Grok's
    // 19 points stay ahead until fewer than 3.4 are left, after sixteen tasks.
    expect(picked).toEqual([
      ...Array<string>(16).fill("xai"),
      ...new Array<string>(2).fill("openai-codex"),
    ]);
    const facts = w.db
      .prepare("SELECT facts_json FROM decisions WHERE task_id = 'audit-3' AND kind = 'routing'")
      .get() as { facts_json: string };
    const grok = JSON.parse(facts.facts_json).candidates.find(
      (c: { provider: string }) => c.provider === "xai",
    );
    expect(grok.percentRemaining).toBe(19);
    expect(grok.charge.windows[0].points).toBe(3);
    w.db.close();
  });

  it("counts active tasks toward the runway: they can make a window run out before its reset (INF-898)", () => {
    const w = world();
    // 22% of Grok's week left with 33.9 hours to go lasts at its observed burn.
    const reading = read("grok", "home-grok", 22);
    const scored = () => w.scores.score(reading, AT, undefined, w.scores.data([reading]));
    expect(scored().lastsThroughReset).toBe(true);
    // At 80% used over 134.1 hours, the 20% two tasks leave lasts 33.5.
    for (const id of ["one", "two"]) w.earlier(id, GROK, "home-grok");
    expect(scored().lastsThroughReset).toBe(false);
    // INF-1714: the set-aside orders candidates inside a band and never moves
    // one between bands; only a fresh reading can.
    expect(scored().band).toBe("room");
    w.db.close();
  });

  it("keeps routing to an allowance active tasks have scored 0, and to a named model on it", () => {
    const w = world();
    for (let index = 0; index < 20; index++) w.earlier(`running-${index}`, GROK, "home-grok");
    const rows = [read("grok", "home-grok")];
    const catalog = buildModelsCatalog([GROK], rows, new Date(AT).toISOString(), AT);
    const router = new Router({
      settings: w.settings,
      decisions: w.decisions,
      placedWork: w.scores,
      quota: { latestModels: () => catalog, latest: () => snapshot(AT, rows) } as QuotaService,
      availableModels: () => [GROK],
    });
    const placed = w.scores.data(rows);
    const next = router.preview("Build", { kind: "implement", basis_verified: true }, { placed });
    expect(next.result.choice).toMatchObject({ provider: "xai" });
    expect(next.candidates?.[0]?.spendPriority).toBe(0);
    // The rule: "Bands stay on raw readings": 19% read is above the floor.
    expect(next.candidates?.[0]?.band).toBe("conserve");
    expect(
      router.preview("Build", { kind: "unclear", override_model_id: GROK.id }, { placed }).result
        .choice,
    ).toMatchObject({ provider: "xai" });
    w.db.close();
  });

  // Regression: the responsiveness repair must preserve ordered commitment for simultaneous starts.
  it.each(["existing", "new"] as const)(
    "orders nine simultaneous %s task starts through the score each committed start leaves",
    async (state) => {
      vi.useFakeTimers();
      vi.setSystemTime(AT);
      let w: ReturnType<typeof world> | undefined;
      const h = setup(fakeCrewmate(), {
        realRouter: (db) => {
          const record = world(db);
          w = record;
          // The arithmetic of the twelve-task burst below, from 7%: four tasks fit.
          const rows = [read("grok", "home-grok", 7), read("codex", "home-codex", 84)];
          return new Router({
            settings: record.settings,
            decisions: record.decisions,
            placedWork: record.scores,
            quota: {
              latestModels: () =>
                buildModelsCatalog([GROK, CODEX], rows, new Date(AT).toISOString(), AT),
              latest: () => snapshot(AT, rows),
            } as QuotaService,
            availableModels: () => [GROK, CODEX],
          });
        },
      });
      if (!w || !h.router) throw new Error("normal placement needs its real routing owner");
      const ids = Array.from({ length: 9 }, (_, index) => `normal-${index}`);
      if (state === "existing")
        for (const id of ids) seedTask(h.tasks, { id, title: "Audit", status: "queued" });
      const shape = { kind: "implement", basis: "plan", basis_verified: true } as const;
      const routed = await Promise.all(
        ids.map((id) =>
          h.supervisor.placement.routeTask(
            id,
            "Audit",
            shape,
            null,
            undefined,
            state === "new"
              ? () => {
                  seedTask(h.tasks, { id, title: "Audit", status: "queued" });
                }
              : undefined,
          ),
        ),
      );
      expect(routed.map((route) => route?.choice?.provider)).toEqual([
        GROK.provider,
        GROK.provider,
        GROK.provider,
        GROK.provider,
        ...ids.slice(4).map(() => CODEX.provider),
      ]);
      const failed = h.router.inOrder(async () => {
        throw new Error("placement refused");
      });
      const next = h.router.inOrder(async () => "next placement");
      await expect(failed).rejects.toThrow("placement refused");
      await expect(next).resolves.toBe("next placement");
      await h.supervisor.disposeAll();
      w.db.close();
    },
  );

  it("concurrent Automatic starts see the first start committed before either attaches to an account", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(AT);
    const w = world();
    // 4% of Grok's week still scores above Codex's 84% until one just-placed
    // task's point is set aside from it.
    const rows = [read("grok", "home-grok", 4), read("codex", "home-codex", 84)];
    const catalog = buildModelsCatalog([GROK, CODEX], rows, new Date(AT).toISOString(), AT);
    const router = new Router({
      settings: w.settings,
      decisions: w.decisions,
      placedWork: w.scores,
      quota: { latestModels: () => catalog, latest: () => snapshot(AT, rows) } as QuotaService,
      availableModels: () => [GROK, CODEX],
    });
    const work = { onWorkDevice: () => () => {}, inReach: () => false } as unknown as WorkDevices;
    let sequence = 0;
    const resources = new ComputerResources({
      work,
      now: () => AT,
      local: {
        read: async () => ({
          epoch: "4f0c2a8e-6b1d-4c3e-9a57-2d8f1e0b7c64",
          sequence: ++sequence,
          status: "sampled",
          sampleMs: 250,
          cpu: { logicalCpus: 10, idleFraction: 0.77 },
          memory: {
            totalBytes: 25165824 * 1024,
            freeBytes: 356672 * 1024,
            purgeableBytes: 335184 * 1024,
            fileBackedBytes: 6852624 * 1024,
          },
        }),
      },
    });
    const feed = new ComputerResourceFeed({
      resources,
      computers: () => [{ computerId: null, label: "This computer" }],
      onComputers: () => () => {},
      onContact: () => () => {},
      emit: () => {},
      now: () => AT,
    });
    const repo = {
      id: "repo",
      name: "Audit",
      path: "/projects/audit",
      setupKind: "clone",
      kind: "project",
      origin: "https://github.com/o/audit.git",
      host: { kind: "github", name: "github.com" },
      delivery: "direct-pr",
      autonomy: false,
      rigor: null,
      runsOn: AUTOMATIC_COMPUTER,
      placementRequirements: { systems: ["macos"], chips: ["arm64"] },
    } as RepoView;
    const placement = new AutomaticPlacement({
      selectors: () => computerSelectors(() => null),
      tasks: w.tasks,
      resources: feed,
      work,
      devices: () => [],
      router,
      repo: () => repo,
      catalog: () => [GROK, CODEX],
      now: () => AT,
      running: () => false,
      localFacts: async () => ({
        system: "macos",
        chip: "arm64",
        physicalComputerId: "a".repeat(64),
        tools: { git: "available" },
        projectAccess: "available",
      }),
    });
    try {
      const first = seedTask(w.tasks, { id: "auto-first", title: "Audit first", status: "queued" });
      const second = seedTask(w.tasks, {
        id: "auto-second",
        title: "Audit second",
        status: "queued",
      });
      const shape = { kind: "implement", basis: "plan", basis_verified: true } as const;
      await Promise.all([
        placement.choose(first, repo, first.title, shape),
        placement.choose(second, repo, second.title, shape),
      ]);
      expect(w.decisions.latestRouting(first.id)?.provider).toBe("xai");
      expect(w.decisions.latestRouting(second.id)?.provider).toBe("openai-codex");
      expect(w.tasks.get(first.id)?.accountId).toBeNull();
    } finally {
      placement.dispose();
      feed.dispose();
      w.db.close();
    }
  });

  // INF-11370 (INF-11366's plan, part 1, gap 7): a computer that runs work
  // counts the work already running on each of its accounts when it picks
  // one, as this Mac does for its own.
  it("starts a task on the account with no work running, on a computer that runs work as on this Mac", async () => {
    // Two Claude logins: each is its own allowance (other providers' readings name no login).
    const fable = { provider: "anthropic-claude", id: "claude-fable-5-1", name: "Fable" };
    const reading = (id: string, remaining: number) => ({
      ...read("claude", id, remaining),
      account: `${id}@example.com`,
    });
    const pickWithOneBusy = async (where: "mini" | null, busy: string) => {
      const w = world();
      const source = where ?? "home";
      const ids = [`${source}-a`, `${source}-b`];
      const readings = ids.map((id) => reading(id, 19));
      w.seed("running", "running", where ?? undefined);
      w.route("running", fable);
      w.tasks.starts.dispatch("running", {
        workspace: { repoDir: "", worktreeDir: "", branch: "" },
        accountId: `${source}-${busy}`,
        assignee: "crewmate",
      });
      const facts = {
        accounts: ids.map((id) => ({
          id,
          providerId: "anthropic-claude",
          kind: "subscription_oauth" as const,
          label: `${id}@example.com`,
          enabled: true,
          connected: true,
          pinned: false,
          createdAt: 1,
          claudeLogin: "own-folder" as const,
        })),
        quota: snapshot(AT, readings),
        served: ids.map((accountId) => ({ accountId, models: [fable] })),
      };
      const selectors = new AccountSelectors({
        home: () => (where === null ? facts : null),
        said: () => (where === null ? null : { providers: [], ...facts }),
        projectOf: () => null,
        decisions: w.decisions,
        marks: new SelectionMarks(() => AT),
        placedWork: w.scores,
        now: () => AT,
      });
      w.seed("next", "running", where ?? undefined);
      const picked = await selectors.at(where).pickForSpawn("next", "anthropic-claude", {
        model: fable.id,
      });
      w.db.close();
      return picked.accountId;
    };
    expect(await pickWithOneBusy("mini", "a")).toBe("mini-b");
    expect(await pickWithOneBusy("mini", "b")).toBe("mini-a");
    expect(await pickWithOneBusy(null, "a")).toBe("home-b");
    expect(await pickWithOneBusy(null, "b")).toBe("home-a");
  });

  // "At 18% on the first mate's account 2 Opus starts land and no Fable."
  it.each([
    { model: OPUS, land: ["mate", "mate", "spare"] },
    { model: FABLE, land: ["spare"] },
  ])(
    "lands $land.length starts of $model.name around the first mate's 15% at 18% left",
    async ({ model, land }) => {
      const w = world();
      const rows = [
        claude("mate", { week: 18, days: 0.297 }),
        claude("spare", { week: 80, days: 5 }),
      ];
      const selector = new AccountSelector({
        decisions: w.decisions,
        placedWork: w.scores,
        quota: { latest: () => snapshot(AT, rows) },
        flagshipAccountId: () => "mate",
        pool: poolOf(model.provider, ["mate", "spare"]),
      });
      const landed: (string | undefined)[] = [];
      for (const [index] of land.entries()) {
        const id = `burst-${index}`;
        w.seed(id, "queued");
        w.route(id, model, "mate");
        landed.push(await selector.selectForSpawn(id, model.provider, { model: model.id }));
      }
      expect(landed).toEqual(land);
      const saved = w.db
        .prepare(
          "SELECT reasons_json, facts_json FROM decisions WHERE kind = 'account' AND task_id = ?",
        )
        .get(`burst-${land.length - 1}`) as { reasons_json: string; facts_json: string };
      // Two Opus starts before this one, or the first Fable: 18 - 2 x 1.5 either way.
      expect(JSON.parse(saved.reasons_json).join(" ")).toContain(
        "15% left after setting aside twice the running and new work (18% read)",
      );
      expect(
        JSON.parse(saved.facts_json).candidates.find(
          (c: { accountId: string }) => c.accountId === "mate",
        ),
      ).toMatchObject({ percentRemaining: 18, status: "skipped: reserved for the first mate" });
      w.db.close();
    },
  );

  // INF-2056 (the app froze for seconds every few seconds): one preview read
  // the record again for every account of every model.
  it("reads the active tasks once per routing preview, however many accounts and models", () => {
    const w = world();
    w.earlier("running", GROK, "home-grok");
    const models = [GROK, { ...GROK, id: "grok-4.3" }, { ...GROK, id: "grok-4.1" }];
    const rows = [read("grok", "home-grok", 84), read("grok", "mini-grok", 19)];
    const catalog = buildModelsCatalog(models, rows, new Date(AT).toISOString(), AT);
    const accounts = new AccountSelector({
      decisions: w.decisions,
      placedWork: w.scores,
      quota: { latest: () => snapshot(AT, rows) },
      flagshipAccountId: () => null,
      pool: poolOf("xai", ["home-grok", "mini-grok"]),
    });
    const router = new Router({
      settings: w.settings,
      decisions: w.decisions,
      placedWork: w.scores,
      quota: { latestModels: () => catalog, latest: () => snapshot(AT, rows) } as QuotaService,
      availableModels: () => models,
      crewAccount: (provider, model, placed) => accounts.crewAccount(provider, model, placed),
    });
    let taskReads = 0;
    const restore = watchStatements(w.db.prepare("SELECT 1"), ({ source }) => {
      if (source.includes("JOIN tasks")) taskReads++;
    });
    try {
      const preview = router.preview(
        "Build",
        { kind: "implement", basis_verified: true },
        { placed: w.scores.data(rows) },
      );
      expect(preview.result.choice?.provider).toBe("xai");
      expect(taskReads).toBe(1);
    } finally {
      restore();
      w.db.close();
    }
  });

  // INF-1714: the model is ranked by the account that will serve it, so the
  // model ranking and the account binding read the same reading.
  it("ranks a model by the account bound to serve it, and saves which one", () => {
    const w = world();
    const rows = [read("grok", "home-grok", 84), read("grok", "mini-grok", 19)];
    const [best] = w.scores.catalog(
      [{ provider: "grok", id: GROK.id, label: "Grok" }],
      rows,
      AT,
      undefined,
      w.scores.data(rows),
    );
    expect(best).toMatchObject({ accountId: "home-grok", effectivePercentRemaining: 84 });
    const [bound] = w.scores.catalog(
      [{ provider: "grok", id: GROK.id, label: "Grok" }],
      rows,
      AT,
      () => "mini-grok",
      w.scores.data(rows),
    );
    expect(bound).toMatchObject({
      accountId: "mini-grok",
      effectivePercentRemaining: 19,
      measuredAt: READ_AT,
      resetsAtMs: rows[1]!.windows[0]!.resetsAtMs,
    });
    w.db.close();
  });

  // INF-5438 round 11 finding 5: a model is ranked only by the account bound
  // to serve it; when that account has no reading, its allowance stays
  // unknown and never borrows a spent sibling's, which would drop the model.
  it("leaves a model unranked when the account bound to serve it has no reading of its own", () => {
    const w = world();
    const rows = [read("grok", "home-grok", 0)];
    const [model] = buildModelsCatalog([GROK], rows, new Date(AT).toISOString(), AT).models;
    if (!model) throw new Error("The catalog lists Grok.");
    expect(model.effectivePercentRemaining).toBe(0);
    const [unread] = w.scores.catalog([model], rows, AT, () => "mini-grok", w.scores.data(rows));
    expect(unread).toEqual({ provider: "grok", id: GROK.id, label: GROK.name });
    const [spent] = w.scores.catalog([model], rows, AT, () => "home-grok", w.scores.data(rows));
    expect(spent).toMatchObject({ accountId: "home-grok", effectivePercentRemaining: 0 });
    w.db.close();
  });
});

// The captain's ask (docs/subscriptions-tab.md, "Use on"): a task whose
// project's only allowed account is spent waits as spent allowance does,
// and never binds an account whose Use on leaves its project out.
describe("a task whose project's allowed account has no room", () => {
  function limitedRouter(onSpentAt: (providers: string[], deviceId?: string) => void) {
    const w = world();
    const rows = [read("grok", "home-grok", 84), read("grok", "mini-grok", 0)];
    const catalog = buildModelsCatalog([GROK], rows, new Date(AT).toISOString(), AT);
    const useOn: Record<string, readonly string[] | undefined> = {
      "home-grok": ["project-other"],
      "mini-grok": undefined,
    };
    const accounts = new AccountSelector({
      decisions: w.decisions,
      placedWork: w.scores,
      quota: { latest: () => snapshot(AT, rows) },
      flagshipAccountId: () => null,
      pool: {
        list: () =>
          ["home-grok", "mini-grok"].map((id) => ({
            id,
            providerId: "xai",
            label: id,
            enabled: true,
          })),
        connectedSync: () => true,
        withheldReason: () => undefined,
        pinnedAccount: () => undefined,
        markSelected: () => {},
        limitedToSync: (id) => useOn[id],
      },
      projectOf: () => "project-site",
    });
    const router = new Router({
      settings: w.settings,
      decisions: w.decisions,
      placedWork: w.scores,
      quota: { latestModels: () => catalog, latest: () => snapshot(AT, rows) } as QuotaService,
      availableModels: () => [GROK],
      crewAccount: (provider, model, placed, taskId) =>
        accounts.crewAccount(provider, model, placed, taskId),
      onSpentAt,
    });
    return { w, accounts, router, useOn, rows };
  }

  it("waits on its allowed account's spent allowance and binds no left-out account", async () => {
    const onSpentAt = vi.fn();
    const { w, accounts, router, rows } = limitedRouter(onSpentAt);
    w.seed("waiting");
    const routed = router.decide(
      "waiting",
      "Build",
      { kind: "implement", basis: "plan", basis_verified: true },
      { placed: w.scores.data(rows) },
    );
    // The model reads the allowed account's spent allowance: nothing is
    // chosen, and the run-out path hears which provider's allowance holds it.
    expect(routed.choice).toBeUndefined();
    expect(onSpentAt).toHaveBeenCalledWith(["xai"], undefined);
    expect(await accounts.selectForSpawn("waiting", "xai", { model: GROK.id })).toBeUndefined();
    w.db.close();
  });

  it("starts on the other account once its Use on lists the project", async () => {
    const { w, accounts, router, useOn, rows } = limitedRouter(() => {});
    w.seed("waiting");
    useOn["home-grok"] = ["project-other", "project-site"];
    const routed = router.decide(
      "waiting",
      "Build",
      { kind: "implement", basis: "plan", basis_verified: true },
      { placed: w.scores.data(rows) },
    );
    expect(routed.choice?.id).toBe(GROK.id);
    expect(await accounts.selectForSpawn("waiting", "xai", { model: GROK.id })).toBe("home-grok");
    w.db.close();
  });
});
