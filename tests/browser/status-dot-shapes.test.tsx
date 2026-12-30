import type { PanelAutomationRule, PanelProps } from "@infinitary/contracts";
import * as m from "@shared/i18n/messages.generated";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import AutomationPanel from "../../src/panels/automation/panel";
import { StatusDot, type StatusDotTone } from "../../src/renderer/src/design/core/StatusDot";
import {
  KeepHomeQuestionView,
  TwoHomesNote,
} from "../../src/renderer/src/settings/TakeOverSection";
import "../../src/renderer/src/design/styles.css";
import "../../src/renderer/src/settings/devices.css";

vi.mock("../../src/panels/automation/panel.css", () => ({ default: "" }));

/**
 * The approved plan for one set of status marks (INF-1395's part for the small dot): the 6 px dot
 * takes shapes so that no dot rests on color alone, a failing automation rule stops reading as on in
 * its panel, and the danger dot in Devices stops drawing grey.
 */

let root: Root | null = null;
let host: HTMLElement | null = null;

function draw(node: ReactNode): HTMLElement {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const drawing = root;
  flushSync(() => drawing.render(node));
  return host;
}

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
});

/** A color token as the page resolves it. */
function token(name: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}

/**
 * The shape a dot paints, read with its color left out, from two points of its 16-unit box: the
 * middle, which only a filled mark covers, and one up and to the left, which a circle's edge
 * covers and a diamond's side does not.
 */
function shapeOf(dot: Element): { shape: string; color: string } {
  const mark = dot.querySelector<SVGGeometryElement>("svg > *");
  if (!mark) throw new Error("the dot draws no shape");
  const style = getComputedStyle(mark);
  const paints = (x: number, y: number) => {
    const point = new DOMPoint(x, y);
    return (
      (style.fill !== "none" && mark.isPointInFill(point)) ||
      (style.stroke !== "none" && mark.isPointInStroke(point))
    );
  };
  const filled = paints(8, 8);
  const round = paints(3.4, 3.4);
  return {
    shape: round ? (filled ? "disc" : "ring") : filled ? "filled diamond" : "hollow diamond",
    color: style.fill === "none" ? style.stroke : style.fill,
  };
}

const PLAN: [tone: StatusDotTone, shape: string, color: string][] = [
  ["ok", "disc", "--ok"],
  ["captain", "disc", "--captain"],
  ["busy", "disc", "--hot"],
  ["idle", "ring", "--fg-3"],
  ["ring", "ring", "--fg-3"],
  ["warn", "hollow diamond", "--warn"],
  ["danger", "filled diamond", "--danger"],
];

test.each(PLAN)("a %s dot is a %s in its own color", (tone, shape, color) => {
  const dot = draw(<StatusDot tone={tone} label="state" />).firstElementChild as Element;
  expect(shapeOf(dot)).toEqual({ shape, color: token(color) });
  // The row's text stays where it was: the shapes keep the dot's 6 px place.
  const { width, height } = dot.getBoundingClientRect();
  expect([width, height]).toEqual([6, 6]);
});

test("a failing automation rule reads as failing in its panel, beside one that is on", async () => {
  const rule = (id: string, more: Partial<PanelAutomationRule>): PanelAutomationRule => ({
    id,
    name: id,
    state: "enabled",
    spec: { kind: "event", integration: "github", event: "issue-opened" },
    prompt: "Say what the new issue asks for.",
    revision: 1,
    nextFire: null,
    lastFired: null,
    captainRequested: true,
    when: "When an issue opens",
    ...more,
  });
  const rules = [
    rule("New issues", {
      failing: { since: Date.now() - 75 * 60_000, reason: "GitHub answered 502" },
    }),
    rule("New releases", {}),
  ];
  const props = {
    reads: {
      subscribe: (name: string, listener: (value: unknown) => void) => {
        listener(name === "automation.list" ? { state: "ready", rules } : { jobs: [] });
        return () => {};
      },
    },
    asks: { subscribe: () => () => {}, onFocus: () => () => {} },
  } as unknown as PanelProps;
  const panel = draw(<AutomationPanel {...props} />);
  const row = (id: string) => {
    const at = panel.querySelector(`[data-automation-rule="${id}"]`);
    return {
      tone: at?.querySelector("[data-tone]")?.getAttribute("data-tone"),
      name: at?.querySelector("button")?.getAttribute("aria-label")?.split(" · ")[1],
    };
  };
  await expect
    .poll(() => row("New issues"))
    .toEqual({ tone: "danger", name: m.automationStateFailing() });
  expect(row("New releases")).toEqual({ tone: "ok", name: m.automationStateEnabled() });
});

test("Devices draws the dot beside two first mates in the danger color", () => {
  const page = draw(
    <>
      <KeepHomeQuestionView
        home="Studio"
        other="Mac mini"
        keeping={null}
        said={null}
        onKeep={() => {}}
      />
      <TwoHomesNote name="Studio" other="Mac mini" />
    </>,
  );
  const dots = [...page.querySelectorAll(".fm-devices-dot")];
  expect(dots.map((dot) => getComputedStyle(dot).backgroundColor)).toEqual([
    token("--danger"),
    token("--danger"),
  ]);
});
