import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HomeRestartRequest } from "@shared/homeUpdate";
import * as m from "@shared/i18n/messages.generated";
import { describe, expect, it, vi } from "vitest";
import { commit, fork, forkUpdatersEachTest } from "../../../tests/helpers/forkCheckout";
import { git } from "../workspace/git";
import type { ForkUpdateChecker } from "./forkUpdates";
import type { RestartToLatestOptions, WorkAtRisk } from "./restartToLatest";

// The person's ask: "I just want the ability to be able to remotely command a
// restart to the latest so Infinitary can be up to date by the time I get to
// the desk." One confirmation from a paired phone builds and installs exactly
// the commit it named, never cuts work it did not name, and otherwise installs
// nothing and says why.

forkUpdatersEachTest();

const PHONE = "Pocket phone";
const short = (sha: string) => sha.slice(0, 7);

/** A fork with main one commit past the installed app, and the work a restart would end. */
async function restarting(
  options: { limits?: RestartToLatestOptions["limits"]; now?: () => number } = {},
) {
  const atRisk: WorkAtRisk[] = [];
  const cannotStop: string[] = [];
  const f = await fork({
    restartWork: { turns: () => [], cannotStop: () => cannotStop, atRisk: () => atRisk },
    // Main is read every 40 ms here, and a crew held in vain rests 100 ms.
    restartTiming: { tickMs: 20, limits: { main: 40, rest: 100, ...options.limits } },
    ...(options.now ? { now: options.now } : {}),
  });
  const next = await commit(f.repo, "ok", "next");
  const checker = f.start();
  return { ...f, next, checker, atRisk, cannotStop };
}

const latest = (checker: ForkUpdateChecker) => {
  if (!checker.toLatest) throw new Error("this updater offers no Restart to latest");
  return checker.toLatest;
};

/** The offer a phone shows, as the confirmation it would send back. */
async function offered(checker: ForkUpdateChecker): Promise<HomeRestartRequest> {
  const { offer, problem } = await latest(checker).offer();
  if (!offer) throw new Error(`nothing was offered: ${problem}`);
  return { offer: offer.id, target: offer.target, running: offer.running };
}

async function confirmed(checker: ForkUpdateChecker): Promise<HomeRestartRequest> {
  const asked = await offered(checker);
  expect(latest(checker).start(asked, PHONE)).toEqual({ started: true, problem: null });
  return asked;
}

const run = (checker: ForkUpdateChecker) => latest(checker).state().run;
const reaches = (checker: ForkUpdateChecker, state: string) =>
  vi.waitFor(() => expect(run(checker)?.state).toBe(state), { timeout: 8_000 });

const job = (key: string, title: string, startedAt = 0): WorkAtRisk => ({
  key,
  title,
  kind: "job",
  startedAt,
});

describe("Restart to latest", { timeout: 30_000 }, () => {
  it("builds and installs the confirmed commit with no second press, and the new app says it runs", async () => {
    const f = await restarting();
    const { offer } = await latest(f.checker).offer();
    expect(offer).toMatchObject({ target: f.next, running: f.installed, built: false });

    await confirmed(f.checker);
    await reaches(f.checker, "restarting");

    expect(f.buildsMade()).toBe(1);
    await vi.waitFor(() => expect(f.handedOver(f.next)).toBe(true));
    // The save a watched update makes cuts what still runs at its limit; this one never does.
    expect(f.work.save).not.toHaveBeenCalled();
    expect(f.work.saveUncut).toHaveBeenCalledTimes(1);

    // The confirmed build runs and no installer waits for it: that is what says the restart is done.
    const updated = f.start(undefined, f.next);
    expect(latest(updated).state()).toMatchObject({
      running: f.next,
      run: { target: f.next, state: "done" },
    });
  });

  it("installs the commit it named, never an older build that waits", async () => {
    const f = await restarting();
    await f.checker.install({ build: true });
    await vi.waitFor(async () => expect((await f.checker.getStatus()).install).toBeDefined(), {
      timeout: 5_000,
    });
    const newest = await commit(f.repo, "ok", "newest");

    const asked = await confirmed(f.checker);
    expect(asked.target).toBe(newest);
    await reaches(f.checker, "restarting");

    await vi.waitFor(() => expect(f.handedOver(newest)).toBe(true));
    expect(f.handedOver(f.next)).toBe(false);
  });

  it("installs nothing when main moves while it builds", async () => {
    const f = await restarting();
    writeFileSync(join(f.builds, "hold"), "");
    await confirmed(f.checker);
    const moved = await commit(f.repo, "ok", "moved");
    await reaches(f.checker, "failed");

    expect(run(f.checker)?.problem).toBe(m.viewHomeRestartMoved({ commit: short(moved) }));
    expect(f.work.saveUncut).not.toHaveBeenCalled();
    rmSync(join(f.builds, "hold"));
    expect(f.handedOver(f.next)).toBe(false);
  });

  it("installs nothing when main moves while the work is saved, and the work goes on", async () => {
    const f = await restarting();
    f.work.saveUncut.mockImplementation(async () => {
      await commit(f.repo, "ok", "moved");
      return "saved";
    });
    await confirmed(f.checker);
    await reaches(f.checker, "failed");

    expect(f.handedOver(f.next)).toBe(false);
    expect(f.work.release).toHaveBeenCalledTimes(1);
    expect((await f.checker.getStatus()).phase).not.toBe("installing");
  });

  it("stops the jobs the confirmation named and waits for one that started later", async () => {
    const f = await restarting();
    f.atRisk.push(job("job:named", "Watch the build"));
    const { offer } = await latest(f.checker).offer();
    expect(offer?.stops).toEqual({
      tasks: [],
      jobs: 1,
      jobsBy: [{ task: "Watch the build", jobs: 1 }],
    });
    if (!offer) return;
    f.atRisk.push(job("job:later", "Train the model"));
    latest(f.checker).start(
      { offer: offer.id, target: offer.target, running: offer.running },
      PHONE,
    );
    await reaches(f.checker, "waiting");
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(run(f.checker)).toMatchObject({ state: "waiting", waitingFor: ["Train the model"] });
    expect(f.work.saveUncut).not.toHaveBeenCalled();
    // The computer's own window says who asked and what it waits for, so it can be cancelled there.
    expect(await f.checker.getStatus()).toMatchObject({
      askedFrom: PHONE,
      work: { state: "saving", tasks: ["Train the model"] },
    });

    f.atRisk.pop();
    await vi.waitFor(() => expect(f.handedOver(f.next)).toBe(true), { timeout: 5_000 });
  });

  it.each([
    ["an approved use of a secret", "secret" as const],
    ["a crewmate's turn that cannot stop safely", "turn" as const],
  ])("waits for %s, though it ran at the confirmation", async (_, kind) => {
    const f = await restarting();
    if (kind === "secret") f.atRisk.push({ ...job("secret", "Deploy"), kind });
    else f.cannotStop.push("Deploy");
    await confirmed(f.checker);
    await reaches(f.checker, "waiting");
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(run(f.checker)?.waitingFor).toEqual(["Deploy"]);
    expect(f.work.saveUncut).not.toHaveBeenCalled();
    f.atRisk.length = 0;
    f.cannotStop.length = 0;
    await vi.waitFor(() => expect(f.handedOver(f.next)).toBe(true), { timeout: 5_000 });
  });

  it("holds the crew again after a rest when running work did not stop in time", async () => {
    const f = await restarting();
    f.work.saveUncut.mockResolvedValueOnce("busy");
    await confirmed(f.checker);

    await vi.waitFor(() => expect(f.handedOver(f.next)).toBe(true), { timeout: 8_000 });
    expect(f.work.saveUncut).toHaveBeenCalledTimes(2);
  });

  it("installs nothing once its time has passed, and names the work that still ran", async () => {
    let clock = Date.now();
    const f = await restarting({ now: () => clock });
    const asked = await offered(f.checker);
    f.atRisk.push(job("job:later", "Train the model"));
    latest(f.checker).start(asked, PHONE);
    await reaches(f.checker, "waiting");
    clock += 90 * 60_000;
    await reaches(f.checker, "failed");

    expect(run(f.checker)?.problem).toBe(m.viewHomeRestartBusy({ work: "Train the model" }));
    expect(f.work.saveUncut).not.toHaveBeenCalled();
    expect(f.handedOver(f.next)).toBe(false);
  });

  it("offers nothing when the running version is already main", async () => {
    const f = await fork({
      restartWork: { turns: () => [], cannotStop: () => [], atRisk: () => [] },
    });
    const checker = f.start();

    expect(await latest(checker).offer()).toEqual({
      offer: null,
      problem: m.updateSourceUpToDate({ branch: "main" }),
    });
    expect(latest(checker).state()).toEqual({
      running: f.installed,
      main: f.installed,
      ahead: false,
    });
    expect(f.buildsMade()).toBe(0);
  });

  it("offers nothing when main no longer holds the running version", async () => {
    const f = await restarting();
    const updated = f.start(undefined, f.next);
    await git(f.repo, ["reset", "-q", "--hard", f.installed]);

    expect(await latest(updated).offer()).toEqual({
      offer: null,
      problem: m.viewHomeRestartNotPast(),
    });
  });

  it("starts one run for one confirmation, however often it is sent", async () => {
    const f = await restarting();
    const other = await offered(f.checker);
    const asked = await confirmed(f.checker);
    expect(latest(f.checker).start(asked, PHONE)).toEqual({ started: true, problem: null });
    // Another phone's open sheet confirms nothing once this run began.
    expect(latest(f.checker).start(other, "Old phone").started).toBe(false);
    await reaches(f.checker, "restarting");
    await vi.waitFor(() => expect(f.handedOver(f.next)).toBe(true));

    expect(f.buildsMade()).toBe(1);
    expect(f.work.saveUncut).toHaveBeenCalledTimes(1);
    // Sent once more to the app that came back: it answers, and starts nothing.
    const updated = f.start(undefined, f.next);
    expect(latest(updated).start(asked, PHONE)).toEqual({ started: true, problem: null });
    expect(run(updated)?.state).toBe("done");
  });

  it("refuses an expired confirmation and one whose commits are not the offer's", async () => {
    let clock = Date.now();
    const f = await restarting({ now: () => clock });
    const asked = await offered(f.checker);
    const refused = { started: false, problem: m.viewHomeRestartExpired() };

    expect(latest(f.checker).start({ ...asked, target: f.installed }, PHONE)).toEqual(refused);
    expect(latest(f.checker).start({ ...asked, running: f.next }, PHONE)).toEqual(refused);
    expect(latest(f.checker).start({ ...asked, offer: "made-up" }, PHONE)).toEqual(refused);
    clock += 10 * 60_000;
    expect(latest(f.checker).start(asked, PHONE)).toEqual(refused);
    expect(run(f.checker)).toBeUndefined();
    expect(f.buildsMade()).toBe(0);
  });

  it("joins the build of the same commit that Build main started", async () => {
    const f = await restarting();
    writeFileSync(join(f.builds, "hold"), "");
    await f.checker.install({ build: true });
    await confirmed(f.checker);
    rmSync(join(f.builds, "hold"));

    await vi.waitFor(() => expect(f.handedOver(f.next)).toBe(true), { timeout: 8_000 });
    expect(f.buildsMade()).toBe(1);
  });

  it("stops its build when it is cancelled, and marks no failure on the commit", async () => {
    const f = await restarting();
    writeFileSync(join(f.builds, "hold"), "");
    await confirmed(f.checker);
    await vi.waitFor(() => expect(run(f.checker)?.percent).toBe(25), { timeout: 5_000 });

    await f.checker.later?.();
    expect(run(f.checker)?.state).toBe("cancelled");
    await vi.waitFor(() => expect(existsSync(join(f.builds, f.next))).toBe(false), {
      timeout: 5_000,
    });
    rmSync(join(f.builds, "hold"));

    expect((await f.checker.getStatus()).problem).toBeUndefined();
    expect(await f.checker.install({ build: true })).toEqual({ ok: true });
    await vi.waitFor(async () => expect((await f.checker.getStatus()).install).toBeDefined(), {
      timeout: 5_000,
    });
    expect(f.handedOver(f.next)).toBe(false);
  });

  it("installs nothing when it is cancelled while it waits, even once that work ends", async () => {
    const f = await restarting();
    const asked = await offered(f.checker);
    f.atRisk.push(job("job:later", "Train the model"));
    latest(f.checker).start(asked, PHONE);
    await vi.waitFor(() => expect(run(f.checker)?.waitingFor).toEqual(["Train the model"]), {
      timeout: 8_000,
    });

    await f.checker.later?.();
    expect(run(f.checker)?.state).toBe("cancelled");

    f.atRisk.pop();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(run(f.checker)?.state).toBe("cancelled");
    expect(f.work.saveUncut).not.toHaveBeenCalled();
    expect(f.handedOver(f.next)).toBe(false);

    await confirmed(f.checker);
    await vi.waitFor(() => expect(f.handedOver(f.next)).toBe(true), { timeout: 8_000 });
    expect(f.buildsMade()).toBe(1);
  });

  it("lets the work go on when it is cancelled during the save, and cancels nothing after the handover", async () => {
    const f = await restarting();
    f.work.saveUncut.mockImplementationOnce(
      ({ signal }) =>
        new Promise((resolve) => {
          signal.addEventListener("abort", () => resolve("withdrawn"), { once: true });
        }),
    );
    await confirmed(f.checker);
    await reaches(f.checker, "saving");
    await f.checker.later?.();
    expect(run(f.checker)?.state).toBe("cancelled");
    expect((await f.checker.getStatus()).phase).not.toBe("installing");
    expect(f.handedOver(f.next)).toBe(false);

    await confirmed(f.checker);
    await reaches(f.checker, "restarting");
    await f.checker.later?.();
    expect(run(f.checker)?.state).toBe("restarting");
  });

  it("gives way to a Restart pressed at the computer", async () => {
    const f = await restarting();
    await f.checker.install({ build: true });
    await vi.waitFor(async () => expect((await f.checker.getStatus()).install).toBeDefined(), {
      timeout: 5_000,
    });
    const newest = await commit(f.repo, "ok", "newest");
    writeFileSync(join(f.builds, "hold"), "");
    await confirmed(f.checker);
    await vi.waitFor(() => expect(run(f.checker)?.percent).toBe(25), { timeout: 5_000 });

    expect(await f.checker.install()).toEqual({ ok: true });
    await reaches(f.checker, "failed");
    rmSync(join(f.builds, "hold"));

    expect(run(f.checker)?.problem).toBe(m.viewHomeRestartOther());
    await vi.waitFor(() => expect(f.handedOver(f.next)).toBe(true));
    expect(f.handedOver(newest)).toBe(false);
  });

  it("says the commit did not build, and touches no work", async () => {
    const f = await restarting();
    const broken = await commit(f.repo, "fails", "broken");
    await confirmed(f.checker);
    await reaches(f.checker, "failed");

    expect(run(f.checker)?.problem).toBe(m.viewHomeRestartNotBuilt({ commit: short(broken) }));
    expect(f.work.saveUncut).not.toHaveBeenCalled();
  });

  it("lets the work go on when the installer gives up", async () => {
    const f = await restarting();
    await confirmed(f.checker);
    await vi.waitFor(() => expect(f.handedOver(f.next)).toBe(true), { timeout: 8_000 });
    writeFileSync(join(f.builds, f.next, "give-up"), "");
    await reaches(f.checker, "failed");

    expect(run(f.checker)?.problem).toBe(m.updateForkNotInstalled({ commit: short(f.next) }));
    expect(f.work.release).toHaveBeenCalledTimes(1);
  });

  it("says the previous version is back when the new one did not start", async () => {
    const f = await restarting();
    await confirmed(f.checker);
    await vi.waitFor(() => expect(f.handedOver(f.next)).toBe(true), { timeout: 8_000 });
    // As go-live.sh leaves it before it starts the old app again.
    writeFileSync(
      join(f.builds, "last.json"),
      `${JSON.stringify({ commit: f.next, outcome: "rolled-back" })}\n`,
    );
    const back = f.start();

    expect(run(back)).toMatchObject({
      state: "rolled-back",
      problem: m.updateForkRolledBack({ commit: short(f.next) }),
    });
    expect(latest(back).state().running).toBe(f.installed);
  });

  // The approved plan: the app checks which commit opened the data and reports
  // success or rollback. A later update at the desk makes that report untrue.
  it("does not call a restart that worked failed when a newer build was installed before anyone read it", async () => {
    const f = await restarting();
    await confirmed(f.checker);
    await vi.waitFor(() => expect(f.handedOver(f.next)).toBe(true), { timeout: 8_000 });
    const newest = await commit(f.repo, "ok", "newest");

    expect(run(f.start(undefined, newest))).toBeUndefined();
  });

  it("drops a restart that did not happen once a later update runs that commit or a newer one", async () => {
    const f = await restarting();
    await confirmed(f.checker);
    await vi.waitFor(() => expect(f.handedOver(f.next)).toBe(true), { timeout: 8_000 });
    writeFileSync(
      join(f.builds, "last.json"),
      `${JSON.stringify({ commit: f.next, outcome: "rolled-back" })}\n`,
    );
    expect(run(f.start())?.state).toBe("rolled-back");
    const newest = await commit(f.repo, "ok", "newest");

    expect(run(f.start(undefined, newest))).toBeUndefined();
    expect(run(f.start(undefined, f.next))).toBeUndefined();
  });

  it("resumes nothing by itself when the app closed before the handover", async () => {
    const f = await restarting();
    writeFileSync(join(f.builds, "hold"), "");
    await confirmed(f.checker);
    await vi.waitFor(() => expect(run(f.checker)?.percent).toBe(25), { timeout: 5_000 });
    f.checker.dispose();
    rmSync(join(f.builds, "hold"));
    const again = f.start();
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(run(again)).toMatchObject({
      state: "failed",
      problem: m.viewHomeRestartClosed({ commit: short(f.next) }),
    });
    expect(f.buildsMade()).toBe(1);
    expect(f.handedOver(f.next)).toBe(false);
    expect(readFileSync(join(f.builds, "restart.json"), "utf8")).toContain('"failed"');
  });
});
