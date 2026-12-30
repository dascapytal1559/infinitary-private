import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import {
  HOME_RESTART_CANCELS,
  HOME_STOPS_MAX,
  type HomeRestart,
  type HomeRestartOffer,
  type HomeRestartRequest,
  type HomeRestartRun,
  type HomeRestartState,
} from "@shared/homeUpdate";
import * as m from "@shared/i18n/messages.generated";
import { UPDATE_PROBLEMS, updateWorded } from "@shared/updateWords";
import { UPDATE_SAVE_LIMIT_MS } from "@shared/workUpdate";
import { z } from "zod";
import type { UpdateSaving } from "./updateWork";

/**
 * Restart to latest (FORK.md, "Updating itself"): one confirmation from a
 * paired view, for one commit of local main, that this computer then carries
 * out by itself, with the view away. It builds the commit or reuses its
 * build, waits until nothing unconfirmed runs, saves the running work with
 * nothing cut, and hands the build to the installer the desktop's Restart
 * uses. Everything it needs of that updater comes through `RestartPort`.
 *
 * It fails closed: main moving, another update, work that does not end, or
 * this app closing each end the run with nothing installed and a reason kept
 * for the next reading. A later start never resumes one.
 */

/** How long a confirmation may wait on the person. */
const OFFER_MS = 10 * 60_000;
/**
 * How long a run waits before it installs nothing. Of 73 background jobs that
 * 17 earlier restarts stopped, about 85% had run for less than this, so most
 * work running at the confirmation ends within it.
 */
const RUN_MS = 90 * 60_000;
/** Work held for the restart goes on after this long, and is held again only after a rest. */
const HOLD_MS = UPDATE_SAVE_LIMIT_MS;
const REST_MS = 5 * 60_000;
const TICK_MS = 1_000;
const MAIN_EVERY_MS = 15_000;
/** How long an ended run stays in the status. */
const NEWS_MS = 24 * 60 * 60_000;

/** Work a restart would end that is not a crewmate's turn, which the save stops by itself. */
export type WorkAtRisk = {
  /** This one run of it: work started after the confirmation never has a confirmed key. */
  key: string;
  /** Its task's title, or what it is. */
  title: string;
  /**
   * - `job`: a background command. `client`: a crewmate's client runs it, as
   *   a subagent. The confirmation names both, so those it named may be stopped.
   * - `first-mate`: its turn. `secret`: an approved use of a secret. Never stopped.
   */
  kind: "job" | "client" | "first-mate" | "secret";
  startedAt: number;
};

export type RestartWork = {
  /** Each task whose running turn the save would stop, by its title. */
  turns: () => string[];
  /** The ones whose session cannot hold its calls: stopping them would cut work. */
  cannotStop: () => string[];
  atRisk: () => WorkAtRisk[];
  /** A run began or ended: this computer stays awake for it (docs/helper.md). */
  moved?: () => void;
};

/** The updater's own steps, as a run uses them (./forkUpdates.ts). */
export type RestartPort = {
  /** The commit this app was built from. */
  running: string;
  /** Local main's commit as it is now; null when it cannot be read. */
  readMain: () => Promise<string | null>;
  /** Whether a commit builds on the running one. */
  carries: (commit: string) => Promise<boolean>;
  built: (commit: string) => boolean;
  /** An install, or a build of another commit, that this run did not start. */
  otherUpdate: (commit: string) => boolean;
  /**
   * Builds the commit, or joins its build; settles when that build ends.
   * `wanted` is asked again where the build first waits for a cancelled one.
   */
  build: (commit: string, wanted: () => boolean) => { joined: boolean; over: Promise<void> };
  /** Stops a build and keeps no failure for it. */
  cancelBuild: (commit: string) => void;
  percent: (commit: string) => number;
  /** Takes the install for this run, so no other can start; `letGo` gives it back. */
  claim: () => void;
  letGo: () => void;
  /** Hands the build to the installer; settles only when that gave up, with the work let go. */
  handOver: (commit: string) => Promise<void>;
  /** The installer runs, whoever started it. */
  installRunning: () => boolean;
  /** How the installer said this commit's install ended, as this app started. */
  ended: (commit: string) => "installed" | "rolled-back" | "not-installed" | null;
};

export type RestartToLatestOptions = {
  port: RestartPort;
  work: RestartWork;
  saving: UpdateSaving;
  /** Where the run is kept, outside the saved data an install may put back. */
  file: string;
  now?: () => number;
  tickMs?: number;
  /** Tests shorten the waits a person would not sit through. */
  limits?: Partial<Record<"offer" | "run" | "hold" | "rest" | "main", number>>;
};

export type RestartToLatest = {
  state: (main: { commit: string | null; ahead: boolean }) => HomeRestart;
  offer: () => Promise<Pick<HomeRestartOffer, "offer" | "problem">>;
  /** Takes the confirmation, once; the same one sent again answers the run it started. */
  start: (asked: HomeRestartRequest, from: string) => { started: boolean; problem: string | null };
  /** Lets the run go; false once the installer has the build, or with none under way. */
  cancel: () => boolean;
  /** The run under way for the window's own notice: who asked, and the work it waits for. */
  underWay: () => { from: string; waitingFor?: string[] } | null;
  /** This app is ending: the run stays as kept, and the next start says it closed. */
  dispose: () => void;
};

const whySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("moved"), to: z.string() }),
  z.object({ kind: z.literal("busy"), work: z.array(z.string()) }),
  z.object({
    kind: z.enum(["other", "unread", "build", "slow", "installer", "closed", "rolled-back"]),
  }),
]);
type Why = z.infer<typeof whySchema>;

const keptSchema = z.object({
  id: z.string(),
  target: z.string(),
  /** The commit that ran when the person confirmed. */
  running: z.string(),
  from: z.string(),
  state: z.string(),
  at: z.number(),
  why: whySchema.optional(),
});
type Kept = Omit<z.infer<typeof keptSchema>, "state"> & { state: HomeRestartState };

type Run = Kept & {
  /** The background work the person confirmed may stop: never a turn or a secret's use. */
  confirmed: ReadonlySet<string>;
  until: number;
  /** The build this run started itself, which its end stops. */
  building?: boolean;
  /** It holds the crew's work: `saved` once every turn stopped. */
  hold?: { saved: boolean };
  /** The tasks whose work the last save could not stop by itself. */
  stuck: string[];
};

const short = (commit: string) => commit.slice(0, 7);
const unique = (titles: string[]) => [...new Set(titles)].slice(0, HOME_STOPS_MAX);

export function createRestartToLatest(options: RestartToLatestOptions): RestartToLatest {
  const { port, work, saving, file } = options;
  const now = options.now ?? Date.now;
  const limits = {
    offer: OFFER_MS,
    run: RUN_MS,
    hold: HOLD_MS,
    rest: REST_MS,
    main: MAIN_EVERY_MS,
    ...options.limits,
  };
  const offers = new Map<
    string,
    { target: string; confirmed: ReadonlySet<string>; expiresAt: number }
  >();
  let kept: Kept | null = readKept();
  let run: Run | null = null;

  function readKept(): Kept | null {
    try {
      return keptSchema.parse(JSON.parse(readFileSync(file, "utf8"))) as Kept;
    } catch {
      return null;
    }
  }

  /** Written whole and moved into place: a run cut mid-write would read as none. */
  function keep(next: Kept): void {
    const { id, target, running, from, state, at, why } = next;
    kept = { id, target, running, from, state, at, ...(why ? { why } : {}) };
    writeFileSync(`${file}.new`, `${JSON.stringify(kept)}\n`);
    renameSync(`${file}.new`, file);
  }

  const cancellable = (state: HomeRestartState) => HOME_RESTART_CANCELS.includes(state);
  const live = (one: Run) => run === one && cancellable(one.state);
  const wait = () =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, options.tickMs ?? TICK_MS);
    });

  /**
   * An update since, from any press, makes how a run ended old news. Until the
   * installer has ended, a handed-over run may read from either commit.
   */
  function overtaken({ state, target, running }: Kept): boolean {
    if (port.running === target) return ["failed", "rolled-back", "cancelled"].includes(state);
    return port.running !== running || state === "done";
  }

  /** How the last program's run came out, once the installer it may have started has ended. */
  function settleKept(): void {
    if (!kept || run || ["done", "failed", "rolled-back", "cancelled"].includes(kept.state)) return;
    if (port.installRunning() || overtaken(kept)) return;
    const ended = kept.state === "restarting" ? port.ended(kept.target) : null;
    const [state, why]: [HomeRestartState, Why?] =
      port.running === kept.target
        ? ["done"]
        : ended === "rolled-back"
          ? ["rolled-back", { kind: "rolled-back" }]
          : ["failed", { kind: kept.state === "restarting" ? "installer" : "closed" }];
    const { why: _, ...was } = kept;
    save({ ...was, state, at: now(), ...(why ? { why } : {}) });
  }

  function save(next: Kept): void {
    try {
      keep(next);
    } catch (error) {
      // The status still says it from memory; only a later start would read the older state.
      console.warn("[update] could not keep how the restart stands:", error);
    }
  }

  function move(one: Run, state: HomeRestartState): void {
    if (one.state === state) return;
    one.state = state;
    one.at = now();
    save(one);
  }

  function end(one: Run, state: HomeRestartState, why?: Why): void {
    if (run !== one) return;
    const { hold, building } = one;
    one.hold = undefined;
    if (why) one.why = why;
    move(one, state);
    run = null;
    if (hold) {
      port.letGo();
      if (hold.saved) saving.release();
      else saving.later();
    }
    if (building) port.cancelBuild(one.target);
    work.moved?.();
  }

  /** The work a restart now would end that the person did not confirm. */
  const unconfirmed = (one: Run) => work.atRisk().filter(({ key }) => !one.confirmed.has(key));

  /** Work that may well end while the crew is held; a longer job is waited for with the crew working on. */
  const brief = ({ kind, startedAt }: WorkAtRisk) =>
    kind === "first-mate" || (kind === "job" && now() - startedAt < limits.hold);

  const waits = (one: Run) => {
    const turns = new Set(work.turns());
    return unique([
      ...unconfirmed(one).map(({ title }) => title),
      ...work.cannotStop(),
      ...one.stuck.filter((title) => turns.has(title)),
    ]);
  };

  const mainRead = new WeakMap<Run, number>();
  /**
   * Whether the run may go on: within its time, with no other update, and
   * main still exactly the confirmed commit. It ends the run otherwise.
   * `fresh` reads main now, and takes no answer as a no.
   */
  async function stands(one: Run, fresh = false): Promise<boolean> {
    if (!live(one)) return false;
    if (now() >= one.until) {
      const work = waits(one);
      end(
        one,
        "failed",
        one.state === "building" || work.length === 0 ? { kind: "slow" } : { kind: "busy", work },
      );
      return false;
    }
    if (!one.hold && port.otherUpdate(one.target)) {
      end(one, "failed", { kind: "other" });
      return false;
    }
    if (!fresh && now() - (mainRead.get(one) ?? 0) < limits.main) return true;
    mainRead.set(one, now());
    const main = await port.readMain();
    if (!live(one)) return false;
    if (main === one.target || (main === null && !fresh)) return true;
    end(one, "failed", main === null ? { kind: "unread" } : { kind: "moved", to: main });
    return false;
  }

  async function build(one: Run): Promise<boolean> {
    if (port.built(one.target)) return true;
    const { joined, over } = port.build(one.target, () => live(one));
    one.building = !joined;
    void (async () => {
      while (one.building !== undefined && (await stands(one))) await wait();
    })().catch((error) => fail(one, error));
    await over;
    one.building = undefined;
    if (!live(one)) return false;
    if (port.otherUpdate(one.target)) end(one, "failed", { kind: "other" });
    else if (!port.built(one.target)) end(one, "failed", { kind: "build" });
    return live(one);
  }

  /** Saves the crew's work and hands the build over; false when work did not end in time. */
  async function restart(one: Run): Promise<boolean> {
    const began = now();
    const hold = { saved: false };
    port.claim();
    one.hold = hold;
    move(one, "saving");
    const outcome = await saving.saveUncut();
    if (!live(one)) {
      // Let go as the save finished, after `end` could still withdraw it.
      if (outcome === "saved") saving.release();
      return true;
    }
    if (outcome === "saved") {
      hold.saved = true;
      while (now() - began < limits.hold) {
        if (unconfirmed(one).length === 0) {
          if (!(await stands(one, true))) return true;
          // Asked again with nothing awaited after it, so no work or words start between.
          if (unconfirmed(one).length === 0 && !saving.wordsLeft()) {
            handOver(one);
            return true;
          }
        } else if (!(await stands(one))) return true;
        await wait();
      }
    } else if (outcome !== "busy") {
      end(one, "cancelled");
      return true;
    }
    one.stuck = unique(work.turns());
    one.hold = undefined;
    port.letGo();
    if (hold.saved) saving.release();
    return false;
  }

  function handOver(one: Run): void {
    if (!port.built(one.target)) {
      end(one, "failed", { kind: "installer" });
      return;
    }
    try {
      // Kept before the installer starts: the next app reads what it was handed.
      keep({ ...one, state: "restarting", at: now() });
      void port.handOver(one.target).then(() => {
        // Heard only while this app still runs: nothing was replaced, and the work goes on.
        one.hold = undefined;
        end(one, "failed", { kind: "installer" });
      });
      one.state = "restarting";
      one.at = now();
    } catch (error) {
      fail(one, error);
    }
  }

  function fail(one: Run, error: unknown): void {
    console.warn("[update] the restart to latest stopped:", error);
    end(one, "failed", { kind: "installer" });
  }

  async function carry(one: Run): Promise<void> {
    if (!(await stands(one, true)) || !(await build(one))) return;
    move(one, "waiting");
    let next = 0;
    while (await stands(one)) {
      const ready = unconfirmed(one).every(brief) && work.cannotStop().length === 0;
      if (ready && now() >= next) {
        if (await restart(one)) return;
        next = now() + limits.rest;
        move(one, "waiting");
      }
      await wait();
    }
  }

  const problemOf = ({ target, why }: Kept): string | undefined => {
    const commit = short(target);
    switch (why?.kind) {
      case undefined:
        return undefined;
      case "moved":
        return m.viewHomeRestartMoved({ commit: short(why.to) });
      case "busy":
        return m.viewHomeRestartBusy({ work: why.work.join(", ") });
      case "slow":
        return m.viewHomeRestartSlow({ commit });
      case "other":
        return m.viewHomeRestartOther();
      case "unread":
        return updateWorded(UPDATE_PROBLEMS.checkFailed);
      case "build":
        return m.viewHomeRestartNotBuilt({ commit });
      case "installer":
        return m.updateForkNotInstalled({ commit });
      case "closed":
        return m.viewHomeRestartClosed({ commit });
      case "rolled-back":
        return m.updateForkRolledBack({ commit });
    }
  };

  function said(): HomeRestartRun | undefined {
    settleKept();
    const one = run ?? kept;
    if (!one || (!run && one.state !== "restarting" && now() - one.at >= NEWS_MS)) return undefined;
    if (overtaken(one)) return undefined;
    const problem = problemOf(one);
    const waitingFor = waitingNow();
    return {
      id: one.id,
      target: one.target,
      state: one.state,
      at: one.at,
      ...(one.state === "building" ? { percent: port.percent(one.target) } : {}),
      ...(waitingFor ? { waitingFor } : {}),
      ...(problem ? { problem: problem.slice(0, 4000) } : {}),
    };
  }

  function waitingNow(): string[] | undefined {
    if (run?.state === "waiting") return waits(run);
    if (run?.state !== "saving") return undefined;
    const status = saving.status();
    return status?.state === "saving"
      ? unique(status.tasks)
      : unique(unconfirmed(run).map(({ title }) => title));
  }

  return {
    state: ({ commit, ahead }) => {
      const one = said();
      return { running: port.running, main: commit, ahead, ...(one ? { run: one } : {}) };
    },
    offer: async () => {
      const none = (problem: string) => ({ offer: null, problem });
      if (run || port.installRunning()) return none(m.updateSourceAlreadyUpdating());
      const main = await port.readMain();
      if (main === null) return none(updateWorded(UPDATE_PROBLEMS.checkFailed));
      if (main === port.running) return none(m.updateSourceUpToDate({ branch: "main" }));
      if (!(await port.carries(main))) return none(m.viewHomeRestartNotPast());
      if (run || port.otherUpdate(main)) return none(m.updateSourceAlreadyUpdating());
      const stopped = work.atRisk().filter(({ kind }) => kind === "job" || kind === "client");
      const jobsBy = new Map<string, number>();
      for (const { title } of stopped) jobsBy.set(title, (jobsBy.get(title) ?? 0) + 1);
      const id = randomUUID();
      const expiresAt = now() + limits.offer;
      for (const [old, { expiresAt: at }] of offers) if (now() >= at) offers.delete(old);
      offers.set(id, {
        target: main,
        confirmed: new Set(stopped.map(({ key }) => key)),
        expiresAt,
      });
      return {
        offer: {
          id,
          target: main,
          running: port.running,
          built: port.built(main),
          stops: {
            tasks: work.turns(),
            jobs: stopped.length,
            jobsBy: [...jobsBy]
              .slice(0, HOME_STOPS_MAX)
              .map(([task, jobs]) => ({ task: task.slice(0, 400), jobs })),
          },
          expiresAt,
          waitMinutes: Math.max(1, Math.round(limits.run / 60_000)),
        },
        problem: null,
      };
    },
    start: (asked, from) => {
      settleKept();
      const known = run ?? kept;
      if (known?.id === asked.offer)
        return known.target === asked.target
          ? { started: true, problem: null }
          : { started: false, problem: m.viewHomeRestartExpired() };
      const offer = offers.get(asked.offer);
      if (
        !offer ||
        now() >= offer.expiresAt ||
        offer.target !== asked.target ||
        asked.running !== port.running
      )
        return { started: false, problem: m.viewHomeRestartExpired() };
      if (run || port.otherUpdate(asked.target))
        return { started: false, problem: m.updateSourceAlreadyUpdating() };
      const one: Run = {
        id: asked.offer,
        target: asked.target,
        running: port.running,
        from,
        state: port.built(asked.target) ? "waiting" : "building",
        at: now(),
        confirmed: offer.confirmed,
        until: now() + limits.run,
        stuck: [],
      };
      try {
        keep(one);
      } catch (error) {
        console.warn("[update] could not keep the confirmed restart, so none started:", error);
        return { started: false, problem: m.updateSourceNotAsked() };
      }
      // One confirmation starts one run: every other offer still open goes with it.
      offers.clear();
      run = one;
      work.moved?.();
      void carry(one).catch((error) => fail(one, error));
      return { started: true, problem: null };
    },
    cancel: () => {
      if (!run || !live(run)) return false;
      end(run, "cancelled");
      return true;
    },
    underWay: () => {
      if (!run) return null;
      const waitingFor = waitingNow();
      return { from: run.from, ...(waitingFor ? { waitingFor } : {}) };
    },
    dispose: () => {
      run = null;
    },
  };
}
