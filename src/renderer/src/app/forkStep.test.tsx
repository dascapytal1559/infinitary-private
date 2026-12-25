import * as m from "@shared/i18n/messages.generated";
import type { ForkUpdate, UpdateStatus } from "@shared/update";
import { UPDATE_WORDS, UPDATE_WORK_WORDS } from "@shared/updateWords";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ForkUpdatePart, trackPoints } from "./ForkUpdatePart";
import { graphLayout, upstreamBadgeX } from "./forkGraph";
import { forkStep } from "./forkStep";

// The captain's redesign of the fork's update notice (INF-148): Build main is
// the primary until main is built, then Restart is; a kept build older than
// main adds Restart to its commit as the secondary. The readings are those
// the plan was drawn from: running 1d9fcec, main 326c2e7 with 31 new commits,
// upstream 4714c40. The branching graph is INF-154's approved timeline: the
// captain's words are quoted where a test holds one.

// Read on the test machine's own clock, so the Checked time shows 4:59 PM in
// any time zone: GitHub's Linux machines run in UTC.
const NOW = new Date(2026, 11, 15, 17, 0).getTime();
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

  // The captain, 26 December 2026: "saving work shouldnt be a button here. restart should be
  // in its place", then "there shouldnt be two buttons here".
  it("offers Cancel restart alone while it saves running work", () => {
    const built = { ...MOVED, built: { commit: "326c2e7" }, unbuilt: 0 };
    const step = forkStep(
      status(built, { work: { state: "saving", tasks: ["Fix login"] } }),
      pressed,
    );
    expect(step).toMatchObject({
      state: "saving",
      primary: { action: "later", label: m.updateForkRestartLater() },
      waiting: ["Fix login"],
    });
    expect(step?.primary?.pending).toBeUndefined();
    expect(step?.secondary).toBeUndefined();
  });

  // The design approved for that ask: between the press and the save the button keeps its word.
  it("keeps Restart's own word, unavailable, between the press and the save", () => {
    const built = { ...MOVED, built: { commit: "326c2e7" }, unbuilt: 0 };
    expect(forkStep(status(built), { ...pressed, busy: true })?.primary).toEqual({
      action: "install",
      label: UPDATE_WORDS.ready,
      pending: UPDATE_WORDS.ready,
    });
  });

  // The same design: "Once saving ends and the update cannot be stopped, no button shows
  // and the line says it is updating."
  it("offers no button once the update cannot be stopped, and says it is updating", () => {
    const built = { ...MOVED, built: { commit: "326c2e7" }, unbuilt: 0 };
    const step = forkStep(status(built, { phase: "installing" }), { ...pressed, busy: true });
    expect(step).toMatchObject({ state: "updating", headline: UPDATE_WORK_WORDS.updating });
    expect(step?.primary).toBeUndefined();
    expect(step?.secondary).toBeUndefined();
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

  // FORK.md, "Updating itself": while the kept build is older than main,
  // Restart at it is the secondary beside Build, a failed build of main too.
  describe("when the build of main fails beside an older kept build", () => {
    const failed = { ...MOVED, built: { commit: "f4ba5ed" }, unbuilt: 2, failed: true };
    const said = {
      problem: m.updateForkBuildFailed({
        commit: "326c2e7",
        log: "~/Library/Application Support/infinitary.fork-builds/326c2e7/build.log",
      }),
    };

    it("keeps Restart to the kept build as the secondary beside Build main", () => {
      const ready = status(failed, { ...said, install: { asksPassword: false, restarts: true } });
      expect(forkStep(ready, pressed)).toMatchObject({
        state: "failed",
        problem: true,
        headline: said.problem,
        primary: { action: "build" },
        secondary: { action: "install" },
      });
      expect(buttons(ready)).toEqual([
        m.updateForkRestartTo({ commit: "f4ba5ed" }),
        m.updateForkBuildMain(),
      ]);
    });

    // Only a ready build installs (FORK.md, "Restart"); the core marks one with `install`.
    it("offers Build main alone once the core says no build can be installed", () => {
      expect(buttons(status(failed, said))).toEqual([undefined, m.updateForkBuildMain()]);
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

/** The text of the element a hook names, tags and the empty comments React writes between texts removed. */
const html = (node: React.ReactElement) => renderToStaticMarkup(node).replace(/<!-- -->/g, "");
const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** One point's list item, from its opening to the next point's or the end of the track. */
const pointHtml = (markup: string, keys: string) =>
  markup.match(new RegExp(`<li data-fork-point="${keys}"[\\s\\S]*?</li>`))?.[0] ?? "";
/** The buttons standing under one point, from their group's opening to its last button's end. */
const actionsHtml = (markup: string, keys: string) =>
  markup.match(
    new RegExp(`<div data-fork-actions-at="${keys}"[^>]*>(<button[\\s\\S]*?</button>)+`),
  )?.[0] ?? "";

describe("the fork's update part", () => {
  const markup = html(<ForkUpdatePart status={status(MOVED)} now={NOW} />);

  it("draws the track with running, local main and upstream's lane", () => {
    expect(markup).toMatch(/data-fork-point="running"[\s\S]*1d9fcec/);
    expect(markup).toMatch(/data-fork-point="main"[\s\S]*326c2e7/);
    expect(markup).toContain(`data-fork-point="upstream"`);
    expect(markup).not.toContain(`data-fork-point="built"`);
  });

  // The captain's ask (INF-150 follow-up): running and local main on one commit are one point.
  it("draws one point carrying both labels when running is local main", () => {
    const same = { ...MOVED, running: MOVED.main, behind: 0, unbuilt: 0, newOnMain: [] };
    const points = trackPoints(same);
    expect(points).toHaveLength(1);
    expect(points[0]?.labels).toEqual([m.updateForkTrackRunning(), m.updateForkTrackMain()]);
    const one = html(<ForkUpdatePart status={status(same)} now={NOW} />);
    expect(one.match(/data-fork-point="running main"/g)).toHaveLength(1);
    expect(one.split("326c2e7").length - 1).toBe(2);
  });

  it("merges a kept build on main's commit, and keeps different commits apart", () => {
    const built = { ...MOVED, built: MOVED.main, unbuilt: 0 };
    expect(trackPoints(built).map((p) => p.keys)).toEqual([["running"], ["built", "main"]]);
  });

  // "Replace idle headline and footer with one left-aligned top row (Checked <time> + refresh icon beside it";
  // its place on Build's row is the browser test's (tests/browser/fork-update-graph.test.tsx).
  it("says when main was read, then Check for updates beside it, and has no footer", () => {
    const top = markup.match(/data-update-check-row=""[\s\S]*?<\/button>/)?.[0] ?? "";
    expect(text(top)).toContain(m.updateForkChecked({ time: "4:59 PM" }));
    expect(top).toMatch(/<button[^>]*aria-label="Check for updates"[^>]*data-update-check=""/);
    expect(markup.match(/data-update-check=""/g)).toHaveLength(1);
    expect(markup).not.toContain(m.shellUpdateInstalled({ version: "0.8.18" }));
    expect(markup).not.toContain(m.updateForkHeadlineMoved({ count: 31 }));
    expect(markup).not.toContain("data-update-installed");
  });

  // "move the conditional content to below the branching graph".
  it("says what a build, a save or a failure is doing below the graph only while it does", () => {
    expect(markup).not.toContain("data-update-line");
    const building = html(
      <ForkUpdatePart
        status={status(
          { ...MOVED, building: true },
          { phase: "checking", percent: 50, notice: "Building." },
        )}
        now={NOW}
      />,
    );
    const top = building.match(/data-update-check-row=""[\s\S]*?<\/button>/)?.[0] ?? "";
    expect(text(top)).toContain(m.updateForkChecked({ time: "4:59 PM" }));
    expect(text(top)).not.toContain("Building.");
    expect(building).toMatch(/data-fork-track=""[\s\S]*data-update-line=""[^>]*>Building\./);
    const failed = html(<ForkUpdatePart status={status({ ...MOVED, failed: true })} now={NOW} />);
    expect(failed).toMatch(/role="alert"[^>]*>[^<]*did not build/);
  });

  // "Put actions at their commit (Build at Local main, Restart at Built)".
  it("puts Build under local main and Restart under the kept build, not upstream's row of buttons", () => {
    expect(actionsHtml(markup, "main")).toContain('data-update-action="build"');
    expect(actionsHtml(markup, "running")).toBe("");
    expect(markup).not.toContain("data-update-buttons");
    const older = { ...MOVED, built: { commit: "f4ba5ed", at: NOW - 3_600_000 }, unbuilt: 2 };
    const kept = html(<ForkUpdatePart status={status(older)} now={NOW} />);
    expect(actionsHtml(kept, "built")).toContain('data-update-action="install"');
    expect(actionsHtml(kept, "built")).toContain(
      `aria-label="${m.updateForkRestartTo({ commit: "f4ba5ed" })}"`,
    );
    expect(actionsHtml(kept, "main")).toContain('data-update-action="build"');
    const done = html(
      <ForkUpdatePart status={status({ ...MOVED, built: MOVED.main, unbuilt: 0 })} now={NOW} />,
    );
    expect(actionsHtml(done, "built main")).toContain('data-update-action="install"');
    expect(done).not.toContain('data-update-action="build"');
  });

  // "restart should be in its place": Cancel restart stands where Restart did, at the kept build.
  it("puts Cancel restart alone at the kept build while work saves, the waiting work below", () => {
    const saving = html(
      <ForkUpdatePart
        status={status(
          { ...MOVED, built: MOVED.main, unbuilt: 0 },
          { work: { state: "saving", tasks: ["Fix login"] } },
        )}
        now={NOW}
      />,
    );
    const at = actionsHtml(saving, "built main");
    expect(at).toContain('data-update-action="later"');
    expect(text(at)).toContain(m.updateForkRestartLater());
    expect(saving.match(/data-update-action="(?!check)/g)).toHaveLength(1);
    expect(saving).toMatch(
      /data-fork-track=""[\s\S]*data-update-line=""[\s\S]*data-update-waiting=""/,
    );
  });

  // "+N badges as clamped hover/focus/click popups": each stretch's count sits on its own line.
  it("counts the commits of each stretch beside its line, upstream's over its dotted track", () => {
    expect(markup).toMatch(/data-fork-span="On upstream, not in main"[\s\S]*\+128/);
    expect(markup).toMatch(/data-fork-span="New on main"[\s\S]*\+31/);
    expect(markup).not.toContain("data-fork-list");
    expect(markup).not.toContain(m.updateForkNotInMain({ count: "128" }));
  });

  // "commitLabel tag-if-exact (hash in title)".
  it("names a commit by its release tag when it has one, keeping the hash as its title", () => {
    const tagged = {
      ...MOVED,
      main: { ...MOVED.main, tag: "v0.8.19" },
      upstream: MOVED.upstream && { ...MOVED.upstream, tag: "v0.8.20" },
    };
    const out = html(<ForkUpdatePart status={status(tagged)} now={NOW} />);
    expect(pointHtml(out, "main")).toContain('title="326c2e7">v0.8.19<');
    expect(out).toContain('title="4714c40">v0.8.20<');
    expect(pointHtml(out, "running")).toContain(">1d9fcec<");
  });

  // INF-154: with no upstream remote the fork's track is drawn straight, with no dotted line.
  it("draws a straight track and no upstream lane when upstream is not known", () => {
    const out = html(<ForkUpdatePart status={status({ ...MOVED, upstream: null })} now={NOW} />);
    expect(out).not.toContain('data-fork-point="upstream"');
    expect(out).not.toContain("stroke-dasharray");
    expect(out).toContain('data-fork-point="main"');
  });

  // INF-176: once upstream moves past a sync merge, the graph still draws the
  // merge curve down to local main, the sync point on upstream's line, and the
  // +N count on the stretch past the sync point.
  it("draws the sync merge curve and upstream count when upstream moved past the merge", () => {
    const syncedMoved: ForkUpdate = {
      ...MOVED,
      upstream: {
        commit: "2fee55f",
        at: NOW - 2 * 60_000,
        notInMain: 3,
        commits: [{ commit: "2fee55f", subject: "perf(devices): log move hand-over steps" }],
        base: { commit: "6bb23d7", tag: "v0.8.19" },
        synced: { from: { commit: "452b0f0", tag: "v0.8.18" } },
      },
    };
    const out = html(<ForkUpdatePart status={status(syncedMoved)} now={NOW} />);
    // Default SSR width is 348 px (not wide): xRight = 343, xSync = 343 - 74 = 269.
    expect(out).toContain('d="M 269 10 C ');
    expect(out).toContain('cx="269" cy="10" r="3"');
    expect(out).toContain('cx="343" cy="10" r="4.25"');
    expect(out).toMatch(/data-fork-span="On upstream, not in main"[\s\S]*\+3/);
    expect(out).not.toContain(m.updateForkSynced());
  });
});

describe("the fork's branching graph geometry", () => {
  // "fork track always runs to the right edge (including 1-point Up to date ...)".
  it.each([348, 520])("runs the last point flush to the right edge of a %s px part", (width) => {
    for (const points of [1, 2, 3] as const) {
      const layout = graphLayout(width, points, true);
      expect(layout.xs.at(-1)).toBe(width - 5);
      expect(layout.aligns.at(-1)).toBe("end");
      expect(layout.xStart).toBe(1);
    }
  });

  // "upstream +N on one axis in 1- and 2-point states (Built center in 3-node)".
  it("keeps upstream's count on one axis for one and two points and over Built for three", () => {
    const one = upstreamBadgeX(graphLayout(348, 1, true), 1, null);
    const two = upstreamBadgeX(graphLayout(348, 2, true), 2, null);
    expect(one).toBe(two);
    const three = graphLayout(348, 3, true);
    expect(upstreamBadgeX(three, 3, null)).toBe(three.xs[1]);
  });
});
