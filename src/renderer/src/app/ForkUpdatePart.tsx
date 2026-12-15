import * as m from "@shared/i18n/messages.generated";
import type { ForkUpdate, UpdateStatus } from "@shared/update";
import { UPDATE_WORDS, UPDATE_WORK_WORDS } from "@shared/updateWords";
import { Button, IconButton } from "../design";
import { useMinute } from "../design/core/useMinute";
import { type ForkStepAction, type ForkStepButton, forkMoment, forkStep } from "./forkStep";
import { useCommandKeys } from "./keyHints";
import { runUpdateStep } from "./UpdateStepView";
import { useUpdateState } from "./updateState";
import type { UpdateStepPresses } from "./updateStep";

/**
 * The fork's one update part (FORK.md, "Updating itself"), drawn by the
 * top-right notice and the Version row alike: a headline, the track of the
 * running build, the kept build, local main and upstream's main, the folded
 * commit lists, and a footer with the version, when main was last read and a
 * small Check for updates. The buttons follow the build (./forkStep.ts).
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
  return <ForkUpdatePart status={status} presses={{ checking, busy, problem, later }} />;
}

type Point = { keys: string[]; labels: string[]; commit: string; at?: number | undefined };

/** Builds that are one commit are one point carrying every label, in track order. */
export function trackPoints(fork: ForkUpdate): Point[] {
  const all = [
    { key: "running", label: m.updateForkTrackRunning(), ...fork.running },
    ...(fork.built ? [{ key: "built", label: m.updateForkTrackBuilt(), ...fork.built }] : []),
    { key: "main", label: m.updateForkTrackMain(), ...fork.main },
  ];
  const points: Point[] = [];
  for (const { key, label, commit, at } of all) {
    const same = points.find((point) => point.commit === commit);
    if (same) {
      same.keys.push(key);
      same.labels.push(label);
    } else points.push({ keys: [key], labels: [label], commit, at });
  }
  return points;
}

function Track({ fork, now, lit }: { fork: ForkUpdate; now: number; lit: string }) {
  const points = trackPoints(fork);
  const when = (at: number | undefined) => (at === undefined ? "" : forkMoment(at, now));
  return (
    <div data-fork-track="" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <ol
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))`,
          margin: 0,
          padding: 0,
          listStyle: "none",
          position: "relative",
        }}
      >
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            top: 4,
            insetInline: 0,
            borderTop: "1px solid var(--line-2)",
          }}
        />
        {points.map((point) => (
          <li
            key={point.keys.join("+")}
            data-fork-point={point.keys.join(" ")}
            style={{
              position: "relative",
              display: "flex",
              flexDirection: "column",
              gap: 2,
              minWidth: 0,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 9,
                height: 9,
                borderRadius: "50%",
                background: point.keys.includes(lit) ? "var(--accent)" : "var(--fg-3)",
                border: "2px solid var(--bg-2)",
                boxSizing: "content-box",
                marginInlineStart: -2,
              }}
            />
            <span style={{ fontSize: "var(--text-xs)", color: "var(--fg-3)" }}>
              {point.labels.join(" · ")}
            </span>
            <span
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "var(--text-xs)",
                color: "var(--fg-1)",
              }}
            >
              {point.commit}
            </span>
            <span style={{ fontSize: "var(--text-xs)", color: "var(--fg-3)" }}>
              {when(point.at)}
            </span>
          </li>
        ))}
      </ol>
      {fork.upstream && (
        <div
          data-fork-point="upstream"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: "var(--text-xs)",
            color: "var(--fg-3)",
          }}
        >
          <span
            aria-hidden="true"
            style={{ flex: "0 0 24px", borderTop: "1px dashed var(--line-2)" }}
          />
          <span>{m.updateForkTrackUpstream()}</span>
          <span style={{ fontFamily: "var(--font-mono)", color: "var(--fg-1)" }}>
            {fork.upstream.commit}
          </span>
          <span>
            {[
              m.updateForkNotInMain({ count: String(fork.upstream.notInMain) }),
              fork.upstream.at === undefined ? "" : forkMoment(fork.upstream.at, now),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
      )}
    </div>
  );
}

function CommitList({
  name,
  label,
  total,
  commits,
}: {
  name: string;
  label: string;
  total: number;
  commits: ForkUpdate["newOnMain"];
}) {
  if (commits.length === 0) return null;
  return (
    <details data-fork-list={name} style={{ fontSize: "var(--text-sm)", color: "var(--fg-2)" }}>
      <summary style={{ cursor: "pointer" }}>
        {label}{" "}
        <span style={{ fontFamily: "var(--font-mono)", color: "var(--fg-3)" }}>{total}</span>
      </summary>
      <ul style={{ margin: "6px 0 0", padding: 0, listStyle: "none" }}>
        {commits.map((entry) => (
          <li key={entry.commit} style={{ display: "flex", gap: 8, padding: "2px 0" }}>
            <span
              style={{
                flex: "none",
                fontFamily: "var(--font-mono)",
                fontSize: "var(--text-xs)",
                color: "var(--fg-3)",
              }}
            >
              {entry.commit}
            </span>
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{entry.subject}</span>
          </li>
        ))}
      </ul>
      <div style={{ fontSize: "var(--text-xs)", color: "var(--fg-3)", marginTop: 4 }}>
        {m.updateForkListNewest()}
      </div>
    </details>
  );
}

function StepButton({
  button,
  variant,
  onAction,
}: {
  button: ForkStepButton;
  variant: "primary" | "secondary" | "ghost";
  onAction: (action: ForkStepAction) => void;
}) {
  const laterKeys = useCommandKeys("updates.later");
  return (
    <Button
      variant={variant}
      size="sm"
      data-update-action={button.action}
      {...(button.action === "later" ? laterKeys : {})}
      {...(button.pending ? { pending: true, pendingLabel: button.pending } : {})}
      onClick={() => onAction(button.action)}
    >
      {button.label}
    </Button>
  );
}

export function ForkUpdatePart({
  status,
  presses = NOTHING_PRESSED,
  now: given,
  onAction = (action) => void runUpdateStep(action),
}: {
  status: UpdateStatus;
  presses?: Omit<UpdateStepPresses, "now">;
  now?: number;
  onAction?: (action: ForkStepAction) => void;
}) {
  const minute = useMinute();
  const now = given ?? minute;
  const step = forkStep(status, { ...presses, now });
  const checkKeys = useCommandKeys("updates.check");
  if (!step) return null;
  const { fork } = step;
  const checked =
    status.checkedAt === undefined
      ? null
      : m.updateForkChecked({
          time: forkMoment(status.checkedAt, now),
        });
  return (
    <div
      data-update-step={step.state}
      data-fork-part=""
      style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}
    >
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
      {step.percent !== undefined && (
        <progress
          aria-label={step.headline}
          value={step.percent}
          max={100}
          style={{ width: "100%", accentColor: "var(--accent)" }}
        />
      )}
      {step.waiting?.map((task) => (
        <div
          key={task}
          data-update-waiting=""
          style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)" }}
        >
          {UPDATE_WORK_WORDS.waitingFor(task)}
        </div>
      ))}
      <Track
        fork={fork}
        now={now}
        lit={fork.built && fork.unbuilt === 0 ? "built" : fork.behind > 0 ? "main" : "running"}
      />
      <CommitList
        name="main"
        label={m.updateForkListNew()}
        total={fork.behind}
        commits={fork.newOnMain}
      />
      {fork.upstream && (
        <CommitList
          name="upstream"
          label={m.updateForkListUpstream()}
          total={fork.upstream.notInMain}
          commits={fork.upstream.commits}
        />
      )}
      <div
        data-update-installed=""
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--space-2)",
          fontSize: "var(--text-sm)",
          color: "var(--fg-3)",
        }}
      >
        <span style={{ flex: 1 }}>
          {[m.shellUpdateInstalled({ version: status.currentVersion }), checked]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <IconButton
          label={UPDATE_WORDS.check}
          tone="quiet"
          size={22}
          data-update-action="check"
          data-update-check=""
          disabled={presses.checking || fork.building}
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
      {(step.primary || step.secondary) && (
        <div
          data-update-buttons=""
          style={{
            display: "flex",
            justifyContent: "flex-end",
            alignItems: "center",
            gap: "var(--space-2)",
          }}
        >
          {step.secondary && (
            <StepButton button={step.secondary} variant="ghost" onAction={onAction} />
          )}
          {step.primary && (
            <StepButton button={step.primary} variant="primary" onAction={onAction} />
          )}
        </div>
      )}
    </div>
  );
}
