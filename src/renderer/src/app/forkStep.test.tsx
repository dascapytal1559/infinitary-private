import * as m from "@shared/i18n/messages.generated";
import type { ForkUpdate, UpdateStatus } from "@shared/update";
import { UPDATE_WORDS } from "@shared/updateWords";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ForkUpdatePart, trackPoints } from "./ForkUpdatePart";
import { forkStep } from "./forkStep";

// The captain's redesign of the fork's update notice (INF-148): Build main is
// the primary until main is built, then Restart is; a kept build older than
// main adds Restart to its commit as the secondary; Check for updates is a
// small icon beside the version. The readings are those the plan was drawn
// from: running 1d9fcec, main 326c2e7 with 31 new commits, upstream 4714c40.

const NOW = Date.UTC(2026, 11, 15, 6, 0);
const MOVED: ForkUpdate = {
  running: { commit: "1d9fcec", at: NOW - 5 * 3_600_000 },
  main: { commit: "326c2e7", at: NOW - 2 * 3_600_000 },
  built: null,
  behind: 31,
  unbuilt: 31,
  building: false,
  failed: false,
  newOnMain: [
    { commit: "326c2e7", subject: "fix(fork): link the diagram tests' docs page in FORK.md" },
    { commit: "fed43fd", subject: "fix(tasks): read a step held by other work as Queued" },
  ],
  upstream: {
    commit: "4714c40",
    at: NOW - 6 * 3_600_000,
    notInMain: 128,
    commits: [{ commit: "4714c40", subject: "fix(home-move): offer Not now on sign-in cards" }],
  },
};
const status = (fork: ForkUpdate, over: Partial<UpdateStatus> = {}): UpdateStatus => ({
  currentVersion: "0.8.18",
  channel: "stable",
  latestVersion: fork.built?.commit ?? fork.main.commit,
  updateAvailable: fork.behind > 0,
  releaseUrl: null,
  upgradeCommand: "",
  checkedAt: NOW - 60_000,
  source: { branch: "main", behind: fork.behind },
  fork,
  ...over,
});
const pressed = { checking: false, busy: false, problem: null, later: null, now: NOW };
const buttons = (s: UpdateStatus) => {
  const step = forkStep(s, pressed);
  return [step?.secondary?.label, step?.primary?.label];
};

describe("the fork's update step", () => {
  it("offers Build main alone while main is unbuilt", () => {
    const step = forkStep(status(MOVED), pressed);
    expect(step?.headline).toBe(m.updateForkHeadlineMoved({ count: 31 }));
    expect(buttons(status(MOVED))).toEqual([undefined, m.updateForkBuildMain()]);
  });

  it("makes Restart the primary once main is built", () => {
    const built = { ...MOVED, built: { commit: "326c2e7" }, unbuilt: 0 };
    expect(forkStep(status(built), pressed)?.headline).toBe(
      m.updateForkHeadlineBuilt({ commit: "326c2e7" }),
    );
    expect(buttons(status(built))).toEqual([undefined, UPDATE_WORDS.ready]);
  });

  it("keeps Build main primary and adds Restart to the older build as the secondary", () => {
    const older = { ...MOVED, built: { commit: "f4ba5ed" }, unbuilt: 2 };
    expect(buttons(status(older))).toEqual([
      m.updateForkRestartTo({ commit: "f4ba5ed" }),
      m.updateForkBuildMain(),
    ]);
  });

  it("shows only the pending Building… button, with its progress, during a build", () => {
    const step = forkStep(
      status({ ...MOVED, building: true }, { phase: "checking", percent: 50, notice: "Building." }),
      pressed,
    );
    expect(step).toMatchObject({
      state: "building",
      percent: 50,
      primary: { action: "build", pending: m.updateForkBuildingButton() },
    });
    expect(step?.secondary).toBeUndefined();
  });

  it("puts Restart later beside Restart while it saves running work", () => {
    const built = { ...MOVED, built: { commit: "326c2e7" }, unbuilt: 0 };
    const step = forkStep(
      status(built, { work: { state: "saving", tasks: ["Fix login"] } }),
      pressed,
    );
    expect(step).toMatchObject({
      state: "saving",
      primary: { action: "install", pending: UPDATE_WORDS.saving },
      secondary: { action: "later", label: m.updateForkRestartLater() },
      waiting: ["Fix login"],
    });
  });

  it("turns a failed build's headline to a problem and offers Build main again", () => {
    const step = forkStep(status({ ...MOVED, failed: true }), pressed);
    expect(step).toMatchObject({
      state: "failed",
      problem: true,
      headline: m.updateForkHeadlineFailed({ commit: "326c2e7" }),
      primary: { action: "build" },
    });
  });

  it("offers nothing once the running build is main", () => {
    const current = { ...MOVED, behind: 0, unbuilt: 0, newOnMain: [], main: MOVED.running };
    const step = forkStep(status(current), pressed);
    expect(step).toMatchObject({
      state: "current",
      headline: m.updateSourceUpToDate({ branch: "main" }),
    });
    expect(step?.primary).toBeUndefined();
  });

  it("draws nothing for a copy that is not a build of the fork", () => {
    const { fork: _, ...plain } = status(MOVED);
    expect(forkStep(plain, pressed)).toBeNull();
  });
});

describe("the fork's update part", () => {
  const markup = renderToStaticMarkup(<ForkUpdatePart status={status(MOVED)} now={NOW} />).replace(
    /<!-- -->/g,
    "",
  );

  it("draws the track with running, local main and upstream's lane", () => {
    expect(markup).toMatch(/data-fork-point="running"[\s\S]*1d9fcec/);
    expect(markup).toMatch(/data-fork-point="main"[\s\S]*326c2e7/);
    expect(markup).toContain(`data-fork-point="upstream"`);
    expect(markup).toContain(m.updateForkNotInMain({ count: "128" }));
    expect(markup).not.toContain(`data-fork-point="built"`);
  });

  // The captain's ask (INF-150 follow-up): running and local main on one commit are one point.
  it("draws one point carrying both labels when running is local main", () => {
    const same = { ...MOVED, running: MOVED.main, behind: 0, unbuilt: 0, newOnMain: [] };
    const points = trackPoints(same);
    expect(points).toHaveLength(1);
    expect(points[0]?.labels).toEqual([m.updateForkTrackRunning(), m.updateForkTrackMain()]);
    const html = renderToStaticMarkup(<ForkUpdatePart status={status(same)} now={NOW} />);
    expect(html.match(/data-fork-point="running main"/g)).toHaveLength(1);
    expect(html.split("326c2e7").length - 1).toBe(1);
  });

  it("merges a kept build on main's commit, and keeps different commits apart", () => {
    const built = { ...MOVED, built: MOVED.main, unbuilt: 0 };
    expect(trackPoints(built).map((p) => p.keys)).toEqual([["running"], ["built", "main"]]);
  });

  it("folds both commit lists, newest subject first", () => {
    expect(markup).toMatch(/<details[^>]*data-fork-list="main"/);
    expect(markup).toMatch(/<details[^>]*data-fork-list="upstream"/);
    expect(markup).not.toMatch(/<details[^>]* open/);
    expect(markup.indexOf("326c2e7")).toBeLessThan(markup.indexOf("fed43fd"));
  });

  it("puts Check for updates in the footer as a labelled icon button", () => {
    expect(markup).toMatch(/<button[^>]*aria-label="Check for updates"[^>]*data-update-check=""/);
    expect(markup).toContain(`${m.shellUpdateInstalled({ version: "0.8.18" })} · `);
    expect(markup).toContain('data-update-action="build"');
  });
});
