import { type TaskStatusReading, taskStatusLabel } from "@shared/taskPresentation";
import type { TaskStage, TaskWho } from "@shared/taskStage";

/** The filled part of the pie each stage draws inside the ring; a stage named in neither draws the ring alone. */
const PIE: Partial<Record<TaskStage, string>> = {
  start: "M8 8V1.75A6.25 6.25 0 0 1 14.25 8z",
  build: "M8 1.75a6.25 6.25 0 0 1 0 12.5z",
  check: "M8 8V1.75A6.25 6.25 0 1 1 1.75 8z",
};

const COLOR: Record<TaskWho, string> = {
  you: "var(--accent)",
  aside: "var(--accent)",
  crew: "var(--warn)",
  rest: "var(--fg-2)",
};

/**
 * How far a task has come as a shape, and who it is with as a color, at every density.
 * The SVG title is the standalone symbol's tooltip. A caller that already shows
 * the same status passes `nativeTitle={false}` and keeps the accessible name.
 */
export function TaskStatusMark({
  reading,
  nativeTitle = true,
  size = 12,
}: {
  reading: TaskStatusReading;
  nativeTitle?: boolean;
  /** Its width and height in pixels; the shape scales whole. */
  size?: number;
}) {
  const { mark, stage, who, wait } = reading;
  const color = who === "rest" && stage === "backlog" ? "var(--fg-3)" : COLOR[who];
  // One screen pixel in the 16-unit box: the ring keeps its line and gap at every size.
  const px = 16 / size;
  return (
    <svg
      data-task-mark={mark}
      data-task-stage={stage}
      data-task-who={who}
      data-task-out-of-reach={reading.outOfReach ? "" : undefined}
      data-task-wait={reading.outOfReach ? undefined : wait}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      role="img"
      aria-label={taskStatusLabel(reading)}
      // The ring stands outside the box, so the shape is one size whoever the task is with.
      style={{ color, flexShrink: 0, overflow: "visible", verticalAlign: "middle" }}
    >
      {nativeTitle ? <title>{taskStatusLabel(reading)}</title> : null}
      {who === "you" && (
        <circle
          data-task-ring=""
          cx="8"
          cy="8"
          r={7 + 1.625 * px}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.25 * px}
        />
      )}
      {stage === "shipped" ? (
        <circle cx="8" cy="8" r="7" fill="currentColor" />
      ) : stage === "dropped" ? (
        <path
          d="M3 3 13 13 M13 3 3 13"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      ) : (
        <>
          <circle
            cx="8"
            cy="8"
            r="6.25"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray={stage === "backlog" ? "2.6 2.31" : undefined}
          />
          {PIE[stage] && <path d={PIE[stage]} fill="currentColor" />}
        </>
      )}
    </svg>
  );
}
