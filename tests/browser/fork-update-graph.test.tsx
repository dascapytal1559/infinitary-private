import type { BuildChangesAsk } from "@shared/buildChanges";
import type { ForkUpdate, UpdateStatus } from "@shared/update";
import { useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import "../../src/renderer/src/design/styles.css";
import { ForkUpdatePart } from "../../src/renderer/src/app/ForkUpdatePart";
import { usePopoverPresence } from "../../src/renderer/src/design/motion";
import { openSize } from "./window";

/**
 * The fork's branching update graph (INF-154), drawn with the app's own
 * stylesheet at the notice's 380 px and the Version row's 520 px: the captain
 * asked for "+N badges as clamped hover/focus/click popups with Esc
 * dismissal", then for a press to bring the whole list up as a card instead, and for geometry "locked to the panel grid" with the stem flush
 * left with Checked and the right dots, Upstream caption and Build flush right.
 */

const NOW = Date.UTC(2026, 11, 15, 6, 0);
const MAIN_COMMITS = [
  {
    commit: "9ad20ec",
    subject: "fix(fork): draw one point when update-track builds share a commit",
  },
];
const UPSTREAM_COMMITS = [
  { commit: "b17ed40", subject: "chore(batch): regenerate the generated files in the batch" },
  { commit: "9f73195", subject: "fix(orchestrator): name the step cards a merge raised" },
];
const FORK: ForkUpdate = {
  running: { commit: "5d45732", at: NOW - 3_600_000 },
  main: { commit: "9ad20ec", at: NOW - 1_800_000 },
  built: null,
  behind: 1,
  unbuilt: 1,
  building: false,
  failed: false,
  newOnMain: MAIN_COMMITS,
  upstream: {
    commit: "b17ed40",
    at: NOW - 4_000_000,
    notInMain: 152,
    commits: UPSTREAM_COMMITS,
    base: { commit: "260ee2d" },
  },
};
const status = (fork: ForkUpdate, over: Partial<UpdateStatus> = {}): UpdateStatus => ({
  currentVersion: "0.8.18",
  channel: "stable",
  latestVersion: fork.main.commit,
  updateAvailable: true,
  releaseUrl: null,
  upgradeCommand: "",
  checkedAt: NOW - 60_000,
  source: { branch: "main", behind: fork.behind },
  fork,
  ...over,
});

beforeEach(openSize);

const roots: { unmount: () => void; host: HTMLElement }[] = [];
afterEach(() => {
  for (const { unmount, host } of roots.splice(0)) {
    unmount();
    host.remove();
  }
});

function draw(
  fork: ForkUpdate,
  width: number,
  over: Partial<UpdateStatus> = {},
  onShowChanges?: (ask: BuildChangesAsk) => Promise<void>,
): HTMLElement {
  const host = document.createElement("div");
  host.style.cssText = `width:${width}px;box-sizing:border-box;padding:14px 16px;background:var(--bg-2);margin:40px`;
  document.body.append(host);
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      <ForkUpdatePart
        status={status(fork, over)}
        now={NOW}
        {...(onShowChanges ? { onShowChanges } : {})}
      />,
    ),
  );
  roots.push({ unmount: () => root.unmount(), host });
  return host;
}

const rect = (element: Element) => element.getBoundingClientRect();
const inner = (host: HTMLElement) => {
  const box = rect(host);
  return { left: box.left + 16, right: box.right - 16 };
};
const badge = (host: HTMLElement, title: string) =>
  host.querySelector<HTMLButtonElement>(`[data-fork-span="${title}"] button`) as HTMLButtonElement;
const popup = (host: HTMLElement) => host.querySelector<HTMLElement>("section[aria-label]");

test("a +N badge opens its commits on hover and focus, and Escape puts them away", async () => {
  const host = draw(FORK, 380);
  const up = badge(host, "On upstream, not in main");
  expect(popup(host), "closed until asked").toBeNull();

  await userEvent.hover(up);
  await expect.poll(() => popup(host)?.textContent).toContain("chore(batch): regenerate");
  expect(popup(host)?.textContent).toContain("b17ed40");
  await userEvent.unhover(up);
  await expect.poll(() => popup(host)).toBeNull();

  up.focus();
  await expect.poll(() => popup(host)?.textContent).toContain("9f73195");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => popup(host)).toBeNull();
});

// The captain's ask, "a hover quick view, + click bring it in as a card": the press puts the list
// away, so it never covers the card, and the plan has the number show it is working meanwhile.
test.each([380, 520])(
  "a press at %s px puts the list away and asks for that stretch's card, once until it is answered",
  async (width) => {
    const asked: BuildChangesAsk[] = [];
    let answer = () => {};
    const onShowChanges = (ask: BuildChangesAsk) => {
      asked.push(ask);
      return new Promise<void>((resolve) => {
        answer = resolve;
      });
    };
    const host = draw(FORK, width, {}, onShowChanges);
    const main = badge(host, "New on main");
    await userEvent.hover(main);
    await expect.poll(() => popup(host)?.textContent).toContain("draw one point");

    await userEvent.click(main);
    await expect.poll(() => main.getAttribute("aria-busy")).toBe("true");
    expect(popup(host)).toBeNull();
    await userEvent.click(main);
    expect(asked).toEqual([{ stretch: "build", from: "5d45732", to: "9ad20ec" }]);
    answer();
    await expect.poll(() => main.getAttribute("aria-busy")).toBeNull();

    badge(host, "On upstream, not in main").focus();
    await userEvent.keyboard("{Enter}");
    expect(asked.at(-1)).toEqual({ stretch: "upstream", from: "9ad20ec", to: "b17ed40" });
    await expect.poll(() => popup(host)).toBeNull();
  },
);

// The approved plan's titles follow the button: what Restart brings once main is built, what a
// build under way brings, and what a new build adds to a kept one.
test("each stretch asks for the commits it runs between", async () => {
  const kept = { commit: "c0ffee1", at: NOW - 2_400_000 };
  const cases: [ForkUpdate, string, BuildChangesAsk][] = [
    [
      { ...FORK, built: FORK.main, unbuilt: 0 },
      "New on main",
      { stretch: "restart", from: "5d45732", to: "9ad20ec" },
    ],
    [
      { ...FORK, building: true, buildingCommit: "c0ffee1" },
      "New on main",
      { stretch: "building", from: "5d45732", to: "c0ffee1" },
    ],
    [
      { ...FORK, built: kept, behind: 2, builtCommits: MAIN_COMMITS, unbuiltCommits: MAIN_COMMITS },
      "Built, not running",
      { stretch: "restart", from: "5d45732", to: "c0ffee1" },
    ],
    [
      { ...FORK, built: kept, behind: 2, builtCommits: MAIN_COMMITS, unbuiltCommits: MAIN_COMMITS },
      "Not built yet",
      { stretch: "adds", from: "c0ffee1", to: "9ad20ec" },
    ],
  ];
  for (const [fork, title, expected] of cases) {
    const asked: BuildChangesAsk[] = [];
    const host = draw(fork, 520, {}, async (ask) => void asked.push(ask));
    await userEvent.click(badge(host, title));
    expect(asked).toEqual([expected]);
  }
});

test("Escape on an open popup is not heard by the window, so the notice stays open", async () => {
  const host = draw(FORK, 380);
  let heard = 0;
  const count = (event: KeyboardEvent) => {
    if (event.key === "Escape") heard += 1;
  };
  window.addEventListener("keydown", count);
  try {
    const up = badge(host, "On upstream, not in main");
    up.focus();
    await expect.poll(() => popup(host)).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(heard).toBe(0);
    await userEvent.keyboard("{Escape}");
    expect(heard).toBe(1);
  } finally {
    window.removeEventListener("keydown", count);
  }
});

test.each([380, 520])("keeps every popup inside a %s px part's own padding", async (width) => {
  const host = draw(FORK, width);
  const box = rect(host);
  for (const title of ["On upstream, not in main", "New on main"]) {
    await userEvent.hover(badge(host, title));
    await expect.poll(() => popup(host)).not.toBeNull();
    const open = rect(popup(host) as HTMLElement);
    expect(open.left, `${title} left`).toBeGreaterThanOrEqual(box.left + 4 - 0.5);
    expect(open.right, `${title} right`).toBeLessThanOrEqual(box.right - 4 + 0.5);
    await userEvent.unhover(badge(host, title));
    await expect.poll(() => popup(host)).toBeNull();
  }
});

test.each([380, 520])("sits on the panel grid at %s px", (width) => {
  const host = draw(FORK, width);
  const { left, right } = inner(host);
  const line = host.querySelector("[data-update-checked]") as HTMLElement;
  const stem = host.querySelector("svg line") as SVGLineElement;
  // The stem starts flush with the Checked text: its round cap reaches the text's own edge.
  expect(Math.abs(rect(stem).left - rect(line).left)).toBeLessThanOrEqual(1);
  // The right dots, the Upstream caption and the Local main column end on one edge.
  const dots = [...host.querySelectorAll("svg circle")].map((circle) => rect(circle).right);
  // A dot's ring (half its stroke) reaches the edge the geometry box stops short of.
  expect(Math.abs(Math.max(...dots) - right)).toBeLessThanOrEqual(1);
  const caption = host.querySelector("[data-fork-point=upstream] span") as HTMLElement;
  expect(rect(caption).right).toBeCloseTo(right, 0);
  const main = host.querySelector("[data-fork-point=main]") as HTMLElement;
  expect(rect(main).right).toBeCloseTo(right, 0);
  const build = host.querySelector(
    "[data-fork-actions-at=main] [data-update-action=build]",
  ) as HTMLElement;
  expect(rect(build).right).toBeCloseTo(right, 0);
  expect(rect(build).left).toBeGreaterThan(left);
  // Both stretches' counts sit on one vertical axis.
  const centres = [...host.querySelectorAll("[data-fork-span] button")].map(
    (b) => rect(b).left + rect(b).width / 2,
  );
  expect(centres[0]).toBeCloseTo(centres[1] as number, 0);
});

test("runs the fork's track to the right edge when running is local main", () => {
  const same = { ...FORK, running: FORK.main, behind: 0, unbuilt: 0, newOnMain: [] };
  const host = draw(same, 380);
  const { right } = inner(host);
  const track = [...host.querySelectorAll("svg path, svg line")].filter(
    (element) => element.getAttribute("stroke") === "var(--line-2)",
  );
  expect(Math.max(...track.map((element) => rect(element).right))).toBeCloseTo(right - 5, 0);
  const point = host.querySelector("[data-fork-point='running main']") as HTMLElement;
  expect(rect(point).right).toBeCloseTo(right, 0);
});

// The captain's ask: "Move the checked button to the same row as building button aligned to the left."
test.each([380, 520])(
  "puts Checked and its refresh icon on Building…'s row, at the left, at %s px",
  (width) => {
    const host = draw({ ...FORK, building: true }, width, {
      phase: "checking",
      percent: 40,
      notice: "Installing packages.",
    });
    const checked = host.querySelector("[data-update-check-row]") as HTMLElement;
    const building = host.querySelector("[data-update-action=build]") as HTMLElement;
    expect(building.textContent).toContain("Building…");
    const centre = (element: Element) => rect(element).top + rect(element).height / 2;
    expect(Math.abs(centre(checked) - centre(building))).toBeLessThanOrEqual(1);
    expect(rect(checked).left).toBeCloseTo(inner(host).left, 0);
    const captions = [...host.querySelectorAll("li[data-fork-point]")].map((li) => rect(li).bottom);
    expect(rect(checked).top).toBeGreaterThanOrEqual(Math.max(...captions));
  },
);

// The captain's ask: "new context is added above the branching graph, which causes a lot of
// shifting of positions that are unnecessary", so what a save adds goes below the graph.
test("keeps the graph in place while a save adds its line, Cancel restart and the work it waits for", () => {
  const graphTop = (host: HTMLElement) =>
    rect(host.querySelector("[data-fork-track] svg") as Element).top - rect(host).top;
  const built = { ...FORK, built: FORK.main, unbuilt: 0 };
  const idle = draw(built, 380);
  const saving = draw(built, 380, {
    work: {
      state: "saving",
      tasks: [
        "Send Apple Health workouts from the location recorder",
        "Show a scannable barcode and the attachment on gift cards",
      ],
      until: NOW + 300_000,
    },
  });
  expect(saving.querySelectorAll("[data-update-waiting]")).toHaveLength(2);
  expect(graphTop(saving)).toBe(graphTop(idle));
  // With no button once updating, the line stays where the save had it.
  const lineTop = (host: HTMLElement) =>
    rect(host.querySelector("[data-update-line]") as Element).top - rect(host).top;
  const updating = draw(built, 380, { phase: "installing" });
  expect(updating.querySelector("[data-fork-actions-at]")).toBeNull();
  expect(lineTop(updating)).toBeCloseTo(lineTop(saving), 0);
});

// The approved fork panel (26 December 2026): Restart becomes Cancel restart in the same
// place, and "A double-click on Restart must not cancel it".
test.each([380, 520])(
  "puts Cancel restart where Restart was at %s px, and a double-click does not press it",
  async (width) => {
    const built = { ...FORK, built: FORK.main, unbuilt: 0 };
    const earlier = { ...built, main: { commit: "c0ffee1", at: NOW }, unbuilt: 1 };
    for (const fork of [built, { ...earlier, built: FORK.main }]) {
      const pressed: string[] = [];
      const host = document.createElement("div");
      host.style.cssText = `width:${width}px;box-sizing:border-box;padding:14px 16px;margin:40px`;
      document.body.append(host);
      const root = createRoot(host);
      const show = (over: Partial<UpdateStatus>) =>
        flushSync(() =>
          root.render(
            <ForkUpdatePart
              status={status(fork, over)}
              now={NOW}
              onAction={(action) => {
                pressed.push(action);
                if (action === "install") show({ work: { state: "saving", tasks: [] } });
              }}
            />,
          ),
        );
      roots.push({ unmount: () => root.unmount(), host });
      show({});
      const restart = host.querySelector("[data-update-action=install]") as HTMLElement;
      const before = rect(restart);
      await userEvent.dblClick(restart);
      const cancel = host.querySelector("[data-update-action=later]") as HTMLElement;
      const after = rect(cancel);
      expect(pressed).toEqual(["install"]);
      expect(after.top).toBeCloseTo(before.top, 0);
      expect(after.height).toBeCloseTo(before.height, 0);
      // Centred on the same point, or flush with the same edge where the point is the last.
      const centred = Math.abs(after.left + after.width / 2 - (before.left + before.width / 2));
      expect(Math.min(centred, Math.abs(after.right - before.right))).toBeLessThanOrEqual(0.5);
      await userEvent.click(cancel);
      expect(pressed).toEqual(["install", "later"]);
    }
  },
);

/** The notice as it opens: the part inside a panel that grows from `--scale-pop`, as the update indicator's does. */
function Opening({ status: drawn }: { status: UpdateStatus }) {
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  usePopoverPresence(true, panel, trigger);
  return (
    <>
      <button ref={trigger} type="button" aria-label="Updates" />
      <div
        ref={panel}
        data-opening=""
        style={{
          width: 380,
          boxSizing: "border-box",
          padding: "14px 16px",
          background: "var(--bg-2)",
        }}
      >
        <ForkUpdatePart status={drawn} now={NOW} />
      </div>
    </>
  );
}

// The approved restyle of the update panel (INF-808): the graph, measured while the notice
// still grows, kept 357 px of 380, so Local main and Build stopped 23 px short of the edge.
test("sits flush right once the notice has grown open", async () => {
  const container = document.createElement("div");
  container.style.margin = "40px";
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => root.render(<Opening status={status({ ...FORK, building: false })} />));
  roots.push({ unmount: () => root.unmount(), host: container });
  const host = container.querySelector("[data-opening]") as HTMLElement;
  const growing = host.getAnimations();
  expect(growing, "the notice grows open").toHaveLength(1);
  await Promise.all(growing.map((animation) => animation.finished));
  await new Promise(requestAnimationFrame);
  const { right } = inner(host);
  const main = host.querySelector("[data-fork-point=main]") as HTMLElement;
  expect(rect(main).right).toBeCloseTo(right, 0);
  const build = host.querySelector(
    "[data-fork-actions-at=main] [data-update-action=build]",
  ) as HTMLElement;
  expect(rect(build).right).toBeCloseTo(right, 0);
  const caption = host.querySelector("[data-fork-point=upstream] span") as HTMLElement;
  expect(rect(caption).right).toBeCloseTo(right, 0);
});

// The approved restyle of the update panel (INF-808): the build's progress is the first mate
// move panel's bar, drawn in the panel's tokens, not the system's grey <progress>.
test("draws a build's progress as a 6 px bar in the panel's tokens", () => {
  const host = draw({ ...FORK, building: true }, 380, {
    phase: "checking",
    percent: 25,
    notice: "Building 9ad20ec from main: installing packages.",
  });
  const bar = host.querySelector("[role=progressbar]") as HTMLElement;
  expect(host.querySelector("progress")).toBeNull();
  expect(bar.getAttribute("aria-valuenow")).toBe("25");
  expect(bar.getAttribute("aria-label")).toBe(
    host.querySelector("[data-update-line]")?.firstChild?.textContent,
  );
  expect(rect(bar).height).toBe(6);
  expect(rect(bar).width).toBeCloseTo(inner(host).right - inner(host).left, 0);
  const fill = bar.querySelector("[data-update-progress-fill]") as HTMLElement;
  expect(rect(fill).width).toBeCloseTo(rect(bar).width * 0.25, 0);
  const colour = (token: string) => {
    const probe = document.createElement("div");
    probe.style.background = `var(${token})`;
    host.append(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  };
  expect(getComputedStyle(bar).backgroundColor).toBe(colour("--bg-3"));
  expect(getComputedStyle(fill).backgroundColor).toBe(colour("--accent"));
});
