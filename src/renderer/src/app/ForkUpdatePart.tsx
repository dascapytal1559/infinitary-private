import type { BuildChangesAsk } from "@shared/buildChanges";
import { FACT_GAP } from "@shared/factGap";
import * as m from "@shared/i18n/messages.generated";
import type { ForkUpdate, UpdateStatus } from "@shared/update";
import { UPDATE_WORDS, UPDATE_WORK_WORDS } from "@shared/updateWords";
import type React from "react";
import { type CSSProperties, useLayoutEffect, useRef, useState } from "react";
import { Button, IconButton } from "../design";
import { useMinute } from "../design/core/useMinute";
import {
  branchPath,
  type GraphAlign,
  type GraphLayout,
  graphLayout,
  mergePath,
  upstreamBadgeX,
} from "./forkGraph";
import {
  type ForkPartAction,
  type ForkStep,
  type ForkStepAction,
  type ForkStepButton,
  forkMoment,
  forkStep,
} from "./forkStep";
import { useCommandKeys } from "./keyHints";
import { showBuildChanges } from "./showBuildChanges";
import { runUpdateStep } from "./UpdateStepView";
import { useUpdateState } from "./updateState";
import type { UpdateStepPresses } from "./updateStep";

/**
 * The fork's one update part (FORK.md, "Updating itself"), drawn by the
 * top-right notice and the Version row alike: a branching graph whose last row
 * holds, at its left, when main was last read with a small Check for updates
 * beside it, and the step's buttons, each under its commit: Build at local
 * main and Restart at the kept build, where Cancel restart takes its place
 * while work saves. What shows only while a build, save, restart or failure is
 * under way - its line and progress and the work a save waits for - sits below
 * the graph, so the graph keeps its place as they come and go. Upstream's dotted line runs along the top; the
 * fork's solid track leaves it at the commit the two last shared and runs to
 * the right edge through the running build, the kept build and local main.
 * Pointing at "+N" over a stretch lists the newest commits in it, and pressing it
 * brings all its changes up as a card (./showBuildChanges.ts). The buttons follow the build
 * (./forkStep.ts), the geometry is ./forkGraph.ts.
 */

const NOTHING_PRESSED: Omit<UpdateStepPresses, "now"> = {
  checking: false,
  busy: false,
  problem: null,
  later: null,
};

/** The part from the update store, as the Version row and the notice draw it. */
export function ForkUpdatePartFromStore({ status }: { status: UpdateStatus }) {
  const { checking, busy, problem, later } = useUpdateState();
  // A Settings row is filled with the solid form of --bg-1, which the dots' rings are cut from.
  return (
    <ForkUpdatePart
      status={status}
      presses={{ checking, busy, problem, later }}
      cutout="var(--settings-solid-bg-1, var(--bg-1))"
    />
  );
}

type Point = {
  keys: string[];
  labels: string[];
  commit: string;
  at?: number | undefined;
  tag?: string | undefined;
};

/** Builds that are one commit are one point carrying every label, in track order. */
export function trackPoints(fork: ForkUpdate): Point[] {
  const all = [
    { key: "running", label: m.updateForkTrackRunning(), ...fork.running },
    ...(fork.built ? [{ key: "built", label: m.updateForkTrackBuilt(), ...fork.built }] : []),
    { key: "main", label: m.updateForkTrackMain(), ...fork.main },
  ];
  const points: Point[] = [];
  for (const { key, label, commit, at, tag } of all) {
    const same = points.find((point) => point.commit === commit);
    if (same) {
      same.keys.push(key);
      same.labels.push(label);
    } else points.push({ keys: [key], labels: [label], commit, at, tag });
  }
  return points;
}

/** A commit is named by its release tag when that exact commit carries one, else by its short id. */
const nameOf = (point: { commit: string; tag?: string | undefined }) => point.tag ?? point.commit;

/** The one three-step ramp every point reads in: title, then id, then time. */
const TITLE: CSSProperties = {
  fontSize: "var(--text-xs)",
  fontWeight: 500,
  color: "var(--fg-1)",
  lineHeight: 1.3,
  whiteSpace: "nowrap",
};
const ID: CSSProperties = {
  fontFamily: "var(--font-mono)",
  fontSize: "var(--text-xs)",
  color: "var(--fg-2)",
  lineHeight: 1.3,
  whiteSpace: "nowrap",
};
const TIME: CSSProperties = {
  fontSize: "var(--text-xs)",
  color: "var(--fg-3)",
  lineHeight: 1.3,
  whiteSpace: "nowrap",
};

/**
 * The part's own width in pixels, read after layout and on every resize; the notice's width before.
 * It is the layout width, which a transform leaves alone: the notice opens grown from
 * `--scale-pop`, and a ResizeObserver never fires again when that transform ends, so a
 * scaled read would keep the graph short of the right edge.
 */
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(348);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const read = () => setWidth(element.offsetWidth || 348);
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

const POPUP_WIDTH = 288;

/**
 * A "+N" over a stretch of the graph: it opens the commits in that stretch
 * on hover and on focus, and Escape puts them away. A press puts them away too
 * and brings the stretch's changes up as a card. The popup stays inside
 * the part's width, which it may overhang by the part's own padding.
 */
function SpanBadge({
  x,
  y,
  width,
  count,
  title,
  commits,
  onPress,
}: {
  x: number;
  y: number;
  width: number;
  count: number;
  title: string;
  commits: ForkUpdate["newOnMain"] | undefined;
  onPress: () => Promise<void>;
}) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [working, setWorking] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const label = `+${count}`;
  const stat: CSSProperties = {
    position: "absolute",
    left: x,
    top: y,
    transform: "translate(-50%, -50%)",
    fontFamily: "var(--font-mono)",
    fontSize: "var(--text-xs)",
    lineHeight: 1,
    color: "var(--fg-3)",
    background: "var(--fork-cutout)",
    padding: "1px 4px",
    whiteSpace: "nowrap",
  };
  if (!commits || commits.length === 0)
    return (
      <span data-fork-span="" style={stat}>
        {label}
      </span>
    );
  const open = !dismissed && (hover || focus);
  const popWidth = Math.min(POPUP_WIDTH, width + 24);
  const popLeft = Math.max(-12, Math.min(x - popWidth / 2, width + 12 - popWidth));
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: forwards hover, focus and Escape of the badge button and its popup; the button itself is the control
    <div
      data-fork-span={title}
      style={{ position: "absolute", left: x, top: y, zIndex: open ? 30 : 4 }}
      onMouseEnter={() => {
        setHover(true);
        setDismissed(false);
      }}
      onMouseLeave={() => setHover(false)}
      onFocus={() => {
        setFocus(true);
        setDismissed(false);
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setFocus(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        // Puts only the popup away: the notice closes on the next Escape.
        event.stopPropagation();
        setDismissed(true);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${label} ${title}`}
        aria-busy={working || undefined}
        onClick={() => {
          if (working) return;
          setDismissed(true);
          setWorking(true);
          void onPress().finally(() => setWorking(false));
        }}
        style={{
          all: "unset",
          boxSizing: "border-box",
          transform: "translate(-50%, -50%)",
          display: "inline-flex",
          alignItems: "center",
          cursor: "pointer",
          fontFamily: "var(--font-mono)",
          fontSize: "var(--text-xs)",
          lineHeight: 1,
          color: open || working ? "var(--fg-1)" : "var(--fg-2)",
          background: open || working ? "var(--bg-3)" : "var(--fork-cutout)",
          border: `1px solid ${open || working ? "var(--accent)" : "var(--line-1)"}`,
          padding: "2px 6px",
          borderRadius: 999,
          whiteSpace: "nowrap",
          boxShadow: "0 0 0 2px var(--fork-cutout)",
          position: "absolute",
        }}
      >
        {label}
      </button>
      {open && (
        <section
          aria-label={title}
          style={{
            position: "absolute",
            top: 9,
            left: popLeft - x,
            width: popWidth,
            paddingTop: 6,
          }}
        >
          <div
            style={{
              background: "var(--bg-3)",
              border: "1px solid var(--line-2)",
              borderRadius: "var(--radius-m)",
              boxShadow: "var(--shadow-2)",
              padding: "8px 10px",
              textAlign: "start",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 8,
                marginBottom: 5,
                ...TIME,
              }}
            >
              <span style={{ ...TITLE }}>{title}</span>
              <span style={{ fontFamily: "var(--font-mono)" }}>{count}</span>
            </div>
            <ul
              style={{
                margin: 0,
                padding: 0,
                listStyle: "none",
                display: "flex",
                flexDirection: "column",
                gap: 3,
              }}
            >
              {commits.map((entry) => (
                <li
                  key={entry.commit}
                  style={{ display: "flex", gap: 7, fontSize: "var(--text-xs)", lineHeight: 1.35 }}
                >
                  <span style={{ ...ID, flex: "none" }}>{entry.commit}</span>
                  <span
                    style={{
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      color: "var(--fg-1)",
                    }}
                  >
                    {entry.subject}
                  </span>
                </li>
              ))}
            </ul>
            {count > commits.length && (
              <div style={{ ...TIME, marginTop: 5 }}>{m.updateForkListNewest()}</div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

/** What the one stretch from the running build to local main asks for: the button there names it. */
function newOnMainAsk(fork: ForkUpdate): BuildChangesAsk {
  const from = fork.running.commit;
  if (fork.built?.commit === fork.main.commit)
    return { stretch: "restart", from, to: fork.main.commit };
  return fork.building
    ? { stretch: "building", from, to: fork.buildingCommit ?? fork.main.commit }
    : { stretch: "build", from, to: fork.main.commit };
}

type PointButton = { button: ForkStepButton; variant: "primary" | "secondary" };

/** Where each of the step's buttons sits: Build and Restart to latest at local main, Restart and Cancel restart at the kept build (else main). */
function buttonsAt(
  points: Point[],
  step: { primary?: ForkStepButton | undefined; secondary?: ForkStepButton | undefined },
): PointButton[][] {
  const at = (key: string) => points.findIndex((point) => point.keys.includes(key));
  const placed: PointButton[][] = points.map(() => []);
  const put = (button: ForkStepButton | undefined, variant: PointButton["variant"]) => {
    if (!button || button.action === "check") return;
    const atMain = button.action === "build" || button.action === "latest" || at("built") === -1;
    const index = atMain ? at("main") : at("built");
    placed[index]?.push({ button, variant });
  };
  put(step.secondary, "secondary");
  put(step.primary, step.primary?.action === "later" ? "secondary" : "primary");
  return placed;
}

const SHORT_LABEL: Partial<Record<ForkPartAction, () => string>> = {
  build: () => m.updateForkBuild(),
  install: () => UPDATE_WORDS.ready,
};

function Graph({
  fork,
  now,
  lit,
  step,
  cutout,
  laterByKey,
  onAction,
  onShowChanges,
  checked,
}: {
  fork: ForkUpdate;
  now: number;
  lit: string;
  step: { primary?: ForkStepButton | undefined; secondary?: ForkStepButton | undefined };
  cutout: string;
  laterByKey: boolean;
  onAction: (action: ForkPartAction) => void;
  onShowChanges: (ask: BuildChangesAsk) => Promise<void>;
  /** When main was last read and Check for updates, at the left of the buttons' row. */
  checked: React.ReactNode;
}) {
  const [ref, measured] = useWidth();
  const points = trackPoints(fork);
  const up = fork.upstream;
  const count = Math.min(3, points.length) as 1 | 2 | 3;
  const layout = graphLayout(measured, count, up !== null);
  const { width, xs, aligns, yUp, yFork, xBranch, xCurveEnd, xRight, xStart } = layout;
  const when = (at: number | undefined) => (at === undefined ? "" : forkMoment(at, now));
  const placed = buttonsAt(points, step);

  const syncIndex = up?.synced ? points.findIndex((point) => point.keys.includes("main")) : -1;
  const hasMerge = syncIndex !== -1;
  const xSync = hasMerge ? (xs[syncIndex] ?? xRight) - (layout.wide ? 96 : 74) : null;
  const upAtBranch = up !== null && !hasMerge && up.notInMain === 0;
  const xUpEnd = upAtBranch
    ? xBranch
    : hasMerge && up?.notInMain === 0
      ? (xSync ?? xRight)
      : xRight;
  const dotted = {
    stroke: "var(--fg-3)",
    strokeWidth: 1.5,
    strokeDasharray: "1.5 4.5",
    strokeLinecap: "round" as const,
  };
  const rail = { stroke: "var(--line-2)", strokeWidth: 1.75 };
  const tip = (cx: number, r: number) => (
    <circle
      cx={cx}
      cy={yUp}
      r={r}
      fill="var(--fork-cutout)"
      stroke="var(--fg-3)"
      strokeWidth={1.5}
    />
  );
  const xFirst = xs[0] ?? xRight;
  const xLast = xs[xs.length - 1] ?? xRight;

  const badges: React.ReactNode[] = [];
  if (up && up.notInMain > 0 && xRight - (xSync ?? xBranch) >= 68)
    badges.push(
      <SpanBadge
        key="up"
        x={upstreamBadgeX(layout, points.length, xSync)}
        y={yUp}
        width={width}
        count={up.notInMain}
        title={m.updateForkListUpstream()}
        commits={up.commits}
        onPress={() =>
          onShowChanges({ stretch: "upstream", from: fork.main.commit, to: up.commit })
        }
      />,
    );
  if (points.length === 2 && fork.behind > 0 && xLast - xFirst >= 50)
    badges.push(
      <SpanBadge
        key="main"
        x={Math.round((xFirst + xLast) / 2)}
        y={yFork}
        width={width}
        count={fork.behind}
        title={m.updateForkListNew()}
        commits={fork.newOnMain}
        onPress={() => onShowChanges(newOnMainAsk(fork))}
      />,
    );
  if (points.length === 3) {
    const mid = xs[1] ?? xFirst;
    const builtAhead = Math.max(0, fork.behind - fork.unbuilt);
    if (mid - xFirst >= 44)
      badges.push(
        <SpanBadge
          key="built"
          x={Math.round((xFirst + mid) / 2)}
          y={yFork}
          width={width}
          count={builtAhead}
          title={m.updateForkListBuilt()}
          commits={fork.builtCommits}
          onPress={() =>
            onShowChanges({
              stretch: "restart",
              from: fork.running.commit,
              to: points[1]?.commit ?? fork.main.commit,
            })
          }
        />,
      );
    if (xLast - mid >= 40)
      badges.push(
        <SpanBadge
          key="unbuilt"
          x={Math.round((mid + xLast) / 2)}
          y={yFork}
          width={width}
          count={fork.unbuilt}
          title={m.updateForkListUnbuilt()}
          commits={fork.unbuiltCommits}
          onPress={() =>
            onShowChanges({
              stretch: "adds",
              from: points[1]?.commit ?? fork.running.commit,
              to: fork.main.commit,
            })
          }
        />,
      );
  }

  const anchor = (align: GraphAlign, index: number): number =>
    align === "start"
      ? Math.max(0, (xs[index] ?? 0) - 4.5)
      : align === "end"
        ? width
        : (xs[index] ?? 0);
  const shift = (align: GraphAlign) =>
    align === "end" ? "translateX(-100%)" : align === "mid" ? "translateX(-50%)" : "none";
  const status =
    up === null
      ? ""
      : [up.notInMain === 0 ? m.updateForkSynced() : "", when(up.at)]
          .filter(Boolean)
          .join(FACT_GAP);
  const upMargin: CSSProperties = upAtBranch
    ? { marginInlineStart: Math.max(0, xBranch - 5) }
    : xSync !== null && up?.notInMain === 0
      ? { marginInlineStart: "auto", marginInlineEnd: Math.max(0, width - (xSync + 5)) }
      : { marginInlineStart: "auto" };

  return (
    <div
      ref={ref}
      data-fork-track=""
      style={{
        ["--fork-cutout" as string]: cutout,
        display: "flex",
        flexDirection: "column",
        gap: 4,
      }}
    >
      {up && (
        <div
          data-fork-point="upstream"
          style={{ display: "flex", alignItems: "baseline", minHeight: 16, width: "100%" }}
        >
          <span style={{ display: "inline-flex", alignItems: "baseline", gap: 5, ...upMargin }}>
            <span style={TITLE}>{m.updateForkTrackUpstream()}</span>
            <span style={ID} title={up.commit}>
              {nameOf(up)}
            </span>
            {status && <span style={TIME}>· {status}</span>}
          </span>
        </div>
      )}
      <div style={{ position: "relative", width: "100%", height: layout.height }}>
        <GraphSvg
          layout={layout}
          rail={rail}
          dotted={dotted}
          upstream={up !== null}
          upAtBranch={upAtBranch}
          xUpEnd={xUpEnd}
          xSync={xSync}
          merge={hasMerge}
          mergeAhead={hasMerge && (up?.notInMain ?? 0) > 0}
          tip={tip}
          xFirst={xFirst}
          xLast={xLast}
          xStart={xStart}
          points={points}
          lit={lit}
          building={fork.building}
          failed={fork.failed}
          pointCount={points.length}
          curve={branchPath(xBranch, yUp, xFirst, yFork, xCurveEnd - xBranch)}
          mergeCurve={
            hasMerge && xSync !== null ? mergePath(xSync, yUp, xs[syncIndex] ?? xRight, yFork) : ""
          }
        />
        {badges}
      </div>
      <ol
        style={{
          position: "relative",
          listStyle: "none",
          margin: 0,
          padding: 0,
          minHeight: 46,
        }}
      >
        {points.map((point, index) => {
          const align = aligns[index] ?? "start";
          return (
            <li
              key={point.keys.join("+")}
              data-fork-point={point.keys.join(" ")}
              style={{
                position: "absolute",
                top: 0,
                left: anchor(align, index),
                display: "flex",
                flexDirection: "column",
                gap: 1,
                minWidth: 0,
                alignItems:
                  align === "start" ? "flex-start" : align === "end" ? "flex-end" : "center",
                textAlign: align === "start" ? "start" : align === "end" ? "end" : "center",
                transform: shift(align),
              }}
            >
              <span style={TITLE}>{point.labels.join(FACT_GAP)}</span>
              <span style={ID} title={point.commit}>
                {nameOf(point)}
              </span>
              <span style={TIME}>{when(point.at)}</span>
            </li>
          );
        })}
      </ol>
      {/* Every child shares one grid cell, so the row takes its tallest child's height and centres the rest on it. */}
      <div
        data-update-actions=""
        style={{
          display: "grid",
          // Never wider than the part: a wider column would overflow to the left in a right-to-left language and take the buttons with it.
          gridTemplateColumns: "minmax(0, 1fr)",
          alignItems: "center",
          justifyItems: "left",
          marginTop: 3,
          // A small button's height, kept while none shows so the line below does not jump.
          minHeight: "calc(var(--text-sm) + 14px)",
        }}
      >
        <div style={{ gridArea: "1 / 1" }}>{checked}</div>
        {placed.map((buttons, index) =>
          buttons.length === 0 ? null : (
            <div
              key={points[index]?.keys.join("+")}
              data-fork-actions-at={points[index]?.keys.join(" ")}
              style={{
                gridArea: "1 / 1",
                display: "flex",
                gap: 6,
                // physical: the graph's x coordinates run from its left and do not mirror, as its points' left does.
                marginLeft: anchor(aligns[index] ?? "start", index),
                transform: shift(aligns[index] ?? "start"),
              }}
            >
              {buttons.map(({ button, variant }) => (
                <StepButton
                  key={button.action}
                  button={button}
                  variant={variant}
                  onAction={onAction}
                  shortLabel={SHORT_LABEL[button.action]?.()}
                  laterByKey={laterByKey}
                />
              ))}
            </div>
          ),
        )}
      </div>
    </div>
  );
}

function GraphSvg({
  layout,
  rail,
  dotted,
  upstream,
  upAtBranch,
  xUpEnd,
  xSync,
  merge,
  mergeAhead,
  tip,
  xFirst,
  xLast,
  xStart,
  points,
  lit,
  building,
  failed,
  pointCount,
  curve,
  mergeCurve,
}: {
  layout: GraphLayout;
  rail: { stroke: string; strokeWidth: number };
  dotted: Record<string, string | number>;
  upstream: boolean;
  upAtBranch: boolean;
  xUpEnd: number;
  xSync: number | null;
  merge: boolean;
  mergeAhead: boolean;
  tip: (cx: number, r: number) => React.ReactNode;
  xFirst: number;
  xLast: number;
  xStart: number;
  points: Point[];
  lit: string;
  building: boolean;
  failed: boolean;
  pointCount: number;
  curve: string;
  mergeCurve: string;
}) {
  const { width, height, yUp, yFork, xBranch, xRight, xs } = layout;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      aria-hidden="true"
      style={{ display: "block", width: "100%", height: "100%", overflow: "visible" }}
    >
      {upstream ? (
        <>
          <line x1={xStart} y1={yUp} x2={xBranch} y2={yUp} {...rail} strokeLinecap="round" />
          {xUpEnd > xBranch && <line x1={xBranch} y1={yUp} x2={xUpEnd} y2={yUp} {...dotted} />}
          {merge && <path d={mergeCurve} fill="none" {...dotted} />}
          <path d={curve} fill="none" {...rail} />
        </>
      ) : (
        <line x1={xStart} y1={yFork} x2={xLast} y2={yFork} {...rail} strokeLinecap="round" />
      )}
      {pointCount > 1 && <line x1={xFirst} y1={yFork} x2={xLast} y2={yFork} {...rail} />}
      {upstream &&
        (upAtBranch ? (
          tip(xBranch, 4.25)
        ) : (
          <>
            <circle
              cx={xBranch}
              cy={yUp}
              r={2.75}
              fill="var(--fork-cutout)"
              stroke="var(--fg-3)"
              strokeWidth={1.5}
            />
            {merge && mergeAhead && xSync !== null && tip(xSync, 3)}
            {merge && !mergeAhead && xSync !== null ? tip(xSync, 4.25) : tip(xRight, 4.25)}
          </>
        ))}
      {points.map((point, index) => {
        const cx = xs[index] ?? xRight;
        const isMain = point.keys.includes("main");
        const isLit = point.keys.includes(lit);
        return (
          <g key={point.keys.join("+")}>
            {isMain && building ? (
              <circle
                cx={cx}
                cy={yFork}
                r={7.75}
                fill="none"
                stroke="var(--accent)"
                strokeWidth={1.5}
                strokeDasharray="2.5 2.5"
              />
            ) : isMain && failed ? (
              <circle
                cx={cx}
                cy={yFork}
                r={7.75}
                fill="none"
                stroke="var(--warn)"
                strokeWidth={1.5}
              />
            ) : point.keys.includes("built") && isLit ? (
              <circle
                cx={cx}
                cy={yFork}
                r={7.75}
                fill="none"
                stroke="var(--accent)"
                strokeWidth={1.25}
                strokeOpacity={0.55}
              />
            ) : null}
            <circle
              cx={cx}
              cy={yFork}
              r={4.5}
              fill={isLit ? "var(--accent)" : "var(--fg-3)"}
              stroke="var(--fork-cutout)"
              strokeWidth={2}
            />
          </g>
        );
      })}
    </svg>
  );
}

function StepButton({
  button,
  variant,
  onAction,
  shortLabel,
  laterByKey,
}: {
  button: ForkStepButton;
  variant: PointButton["variant"];
  onAction: (action: ForkPartAction) => void;
  /** What a button at its commit reads; the full label stays its accessible name. */
  shortLabel?: string | undefined;
  /** The Update later command presses this Cancel restart, so it shows that command's keys. */
  laterByKey: boolean;
}) {
  const laterKeys = useCommandKeys("updates.later");
  return (
    <Button
      variant={variant}
      size="sm"
      data-update-action={button.action}
      {...(shortLabel ? { "aria-label": button.label } : {})}
      {...(button.action === "later" && laterByKey ? laterKeys : {})}
      {...(button.pending ? { pending: true, pendingLabel: button.pending } : {})}
      onClick={(event) => {
        // Cancel restart takes Restart's place, so a double-click on Restart
        // can land its second click here; `detail` counts clicks in a row.
        if (button.action === "later" && event.detail > 1) return;
        onAction(button.action);
      }}
    >
      {shortLabel ?? button.label}
    </Button>
  );
}

export function ForkUpdatePart({
  status,
  presses = NOTHING_PRESSED,
  now: given,
  onAction = (action) => void runUpdateStep(action),
  onShowChanges = showBuildChanges,
  cutout,
}: {
  status: UpdateStatus;
  presses?: Omit<UpdateStepPresses, "now">;
  now?: number;
  onAction?: (action: ForkStepAction) => void;
  onShowChanges?: (ask: BuildChangesAsk) => Promise<void>;
  cutout?: string;
}) {
  const minute = useMinute();
  const now = given ?? minute;
  const step = forkStep(status, { ...presses, now });
  if (!step) return null;
  // Below the graph, a line says what is happening only while something is.
  const active =
    step.state === "building" ||
    step.state === "failed" ||
    step.state === "saving" ||
    step.state === "updating" ||
    step.state === "resuming" ||
    step.problem ||
    presses.later !== null;
  return (
    <ForkStepPart
      step={{ ...step, active }}
      checkedAt={status.checkedAt}
      checking={presses.checking}
      checkOff={presses.checking || step.fork.building}
      now={now}
      onAction={(action) => {
        if (action !== "latest") onAction(action);
      }}
      onShowChanges={onShowChanges}
      {...(cutout ? { cutout } : {})}
      laterByKey
    />
  );
}

/** The graph with one step's buttons and, while `active`, its line: this computer's own, or the first mate's computer's from afar. */
export function ForkStepPart({
  step,
  checkedAt,
  checking,
  checkOff,
  now,
  onAction,
  onShowChanges,
  cutout = "var(--bg-2)",
  laterByKey = false,
}: {
  step: ForkStep & { fork: ForkUpdate; active: boolean };
  checkedAt: number | undefined;
  checking: boolean;
  /** Check for updates cannot be pressed now. */
  checkOff: boolean;
  now: number;
  onAction: (action: ForkPartAction) => void;
  onShowChanges: (ask: BuildChangesAsk) => Promise<void>;
  /** The surface the part sits on, which the graph's dots cut their rings from. */
  cutout?: string;
  laterByKey?: boolean;
}) {
  const checkKeys = useCommandKeys("updates.check");
  const { fork, active } = step;
  const checked =
    checking && !fork.building
      ? UPDATE_WORDS.checking
      : checkedAt === undefined
        ? null
        : m.updateForkChecked({ time: forkMoment(checkedAt, now) });
  return (
    <div
      data-update-step={step.state}
      data-fork-part=""
      style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}
    >
      <Graph
        fork={fork}
        now={now}
        lit={fork.built && fork.unbuilt === 0 ? "built" : fork.behind > 0 ? "main" : "running"}
        step={step}
        cutout={cutout}
        laterByKey={laterByKey}
        onAction={onAction}
        onShowChanges={onShowChanges}
        checked={
          <div
            data-update-check-row=""
            style={{ display: "flex", alignItems: "center", justifyContent: "flex-start", gap: 3 }}
          >
            <div
              data-update-checked=""
              role="status"
              style={{ minWidth: 0, fontSize: "var(--text-sm)", color: "var(--fg-3)" }}
            >
              {checked}
            </div>
            <IconButton
              label={UPDATE_WORDS.check}
              tone="quiet"
              size={22}
              data-update-action="check"
              data-update-check=""
              disabled={checkOff}
              {...checkKeys}
              onClick={() => onAction("check")}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
                <path d="M21 3v5h-5" />
                <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
                <path d="M8 16H3v5" />
              </svg>
            </IconButton>
          </div>
        }
      />
      {active && (
        <div
          data-update-line=""
          role={step.problem ? "alert" : "status"}
          style={{
            fontSize: "var(--text-sm)",
            color: step.problem ? "var(--warn)" : "var(--fg-1)",
          }}
        >
          {step.headline}
          {step.percent !== undefined && (
            <>
              {" "}
              <span style={{ fontFamily: "var(--font-mono)" }}>{Math.round(step.percent)}%</span>
            </>
          )}
        </div>
      )}
      {/* Not the native <progress>, which draws the system's grey track: this is the
          first mate move panel's bar (settings/movePanel.css), drawn in the panel's tokens. */}
      {step.percent !== undefined && (
        <div
          role="progressbar"
          aria-label={step.headline}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(step.percent)}
          style={{
            position: "relative",
            height: 6,
            borderRadius: 2,
            background: "var(--bg-3)",
            boxShadow: "inset 0 0 0 1px var(--line-1)",
            overflow: "hidden",
          }}
        >
          <i
            data-update-progress-fill=""
            style={{
              position: "absolute",
              inset: "0 auto 0 0",
              width: `${step.percent}%`,
              background: "var(--accent)",
              transition: "width var(--dur-slow) var(--ease-out)",
            }}
          />
        </div>
      )}
      {(step.waiting?.length ?? 0) > 0 && (
        <div>
          {step.waiting?.map((task) => (
            <div
              key={task}
              data-update-waiting=""
              style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)" }}
            >
              {UPDATE_WORK_WORDS.waitingFor(task)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
