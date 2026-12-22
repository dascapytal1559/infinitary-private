import * as m from "@shared/i18n/messages.generated";
import {
  offeredCount,
  olderThan,
  type ProgramComputer,
  type ProgramRow,
  type ProgramUpdatesView,
  programUpdatesRunning,
  updateList,
} from "@shared/programUpdates";
import type React from "react";
import { useEffect, useRef } from "react";
import { Button, IconButton } from "../design";
import { focusWithRing } from "../design/focus";
import { usePopoverPresence } from "../design/motion";
import { useCommandKeys } from "./keyHints";
import {
  everyOfferedUpdate,
  setProgramNoticeOpen as setOpen,
  updatePrograms,
  useProgramUpdates,
  useProgramUpdatesReading,
} from "./programUpdatesState";

/** What one program's line says beside its name: the versions, then where its update stands. */
export function programLine(row: ProgramRow): string {
  const version = row.version ?? "";
  const versions =
    row.newest && row.version && olderThan(row.version, row.newest)
      ? m.updateProgramsNewer({ name: row.name, version, newest: row.newest })
      : row.minimum && row.version && olderThan(row.version, row.minimum)
        ? m.updateProgramsBelow({ name: row.name, version, minimum: row.minimum })
        : m.updateProgramsAt({ name: row.name, version });
  return versions;
}

/** Where a program's update stands, or nothing before one was asked. */
export function programStepWords(row: ProgramRow): string | null {
  switch (row.step) {
    case "waiting":
      return m.updateProgramsWaiting();
    case "updating":
      return m.updateProgramsUpdating();
    case "updated":
      return row.newest && row.version && olderThan(row.version, row.newest)
        ? m.updateProgramsUnchanged({ version: row.version })
        : m.updateProgramsUpdated({ version: row.version ?? "" });
    case "failed":
      return row.refused === "moved"
        ? m.updateProgramsMoved()
        : row.refused === "out-of-reach"
          ? m.updateProgramsOutOfReach()
          : row.refused === "needs-infinitary"
            ? m.updateProgramsNeedsInfinitary()
            : m.updateProgramsFailed();
    default:
      return null;
  }
}

/**
 * The update list as a table, one row per computer and its programs
 * (the captain's picture of T3 Code's "Update 1 machine?"): each program's
 * installed and newest versions, then where its update stands, and a
 * computer too old to say which programs it runs says to update Infinitary
 * there first.
 */
export function ProgramUpdatesTable({ computers }: { computers: ProgramComputer[] }) {
  return (
    <table
      data-program-updates-table=""
      style={{
        width: "100%",
        borderCollapse: "collapse",
        fontSize: "var(--text-sm)",
        color: "var(--fg-1)",
      }}
    >
      <thead>
        <tr style={{ color: "var(--fg-3)", textAlign: "start" }}>
          {/* The names column takes only its longest name, so the programs never move under it as their lines change. */}
          <th scope="col" style={{ ...HEAD, width: "1%", whiteSpace: "nowrap" }}>
            {m.updateProgramsComputer()}
          </th>
          <th scope="col" style={HEAD}>
            {m.updateProgramsPrograms()}
          </th>
        </tr>
      </thead>
      <tbody>
        {computers.map((computer) => (
          <tr key={computer.deviceId ?? ""} data-program-computer={computer.deviceId ?? "home"}>
            <th scope="row" style={{ ...CELL, fontWeight: 500, whiteSpace: "nowrap" }}>
              {computer.name}
            </th>
            <td style={CELL}>
              {computer.needsInfinitary ? (
                <span data-program-needs-infinitary="" style={{ color: "var(--fg-2)" }}>
                  {m.updateProgramsNeedsInfinitary()}
                </span>
              ) : (
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}>
                  {computer.programs.map((row) => {
                    const step = programStepWords(row);
                    return (
                      <li key={row.program} data-program={row.program} data-step={row.step}>
                        <div style={{ fontFamily: "var(--font-mono)" }}>{programLine(row)}</div>
                        {step && (
                          <div
                            data-program-step=""
                            style={{
                              color: row.step === "failed" ? "var(--danger)" : "var(--fg-2)",
                            }}
                          >
                            {step}
                          </div>
                        )}
                        {row.step === "failed" && row.output && (
                          <pre
                            data-program-output=""
                            style={{
                              margin: "4px 0 0",
                              maxHeight: 96,
                              overflow: "auto",
                              whiteSpace: "pre-wrap",
                              fontFamily: "var(--font-mono)",
                              fontSize: "var(--text-xs)",
                              color: "var(--fg-3)",
                            }}
                          >
                            {row.output}
                          </pre>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const HEAD: React.CSSProperties = {
  textAlign: "start",
  fontWeight: 400,
  padding: "0 12px 6px 0",
  borderBottom: "1px solid var(--line-1)",
};
const CELL: React.CSSProperties = {
  textAlign: "start",
  verticalAlign: "top",
  padding: "8px 12px 8px 0",
  borderBottom: "1px solid var(--line-1)",
};

/** Whether the update list has a press left in it: an update offered that is not under way. */
export function canUpdate(view: ProgramUpdatesView): boolean {
  return (
    everyOfferedUpdate(view) !== null &&
    view.computers.some((computer) =>
      computer.programs.some(
        (row) => row.offered && row.step !== "updating" && row.step !== "waiting",
      ),
    )
  );
}

/**
 * The top-right program update notice, beside Infinitary's own: it shows
 * while any computer has a newer release of a program its crew runs, or an
 * update under way, and opens "Update N computers?" with the list and one
 * Update for all of it. Every window draws it, a window that controls
 * another included, since the list is the first mate's computer's.
 */
export function ProgramUpdatesNotice() {
  useProgramUpdatesReading();
  const view = useProgramUpdates((state) => state.view);
  const open = useProgramUpdates((state) => state.noticeOpen);
  const keys = useCommandKeys("updates.programs");
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const drawn = usePopoverPresence(open, panelRef, buttonRef);
  const count = view ? offeredCount(view) : { programs: 0, computers: 0 };
  const listed = view ? updateList(view).filter((computer) => !computer.needsInfinitary) : [];
  const shown = listed.length > 0;

  useEffect(() => {
    if (!shown && open) setOpen(false);
  }, [shown, open]);

  useEffect(() => {
    if (open && drawn) {
      // Update, the step the notice is for, comes after Not now.
      const buttons = panelRef.current?.querySelectorAll<HTMLButtonElement>(
        "[data-program-update-buttons] button:not([disabled])",
      );
      const last = buttons?.[buttons.length - 1];
      if (last) focusWithRing(last);
    }
  }, [open, drawn]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!view || !shown) return null;
  const noDrag = { WebkitAppRegion: "no-drag" } as React.CSSProperties;
  const running = programUpdatesRunning(view);

  return (
    <div ref={rootRef} data-program-updates-notice="" style={{ position: "relative", ...noDrag }}>
      <IconButton
        ref={buttonRef}
        label={
          count.programs > 0
            ? m.updateProgramsAvailable({ count: count.programs })
            : running
              ? m.updateProgramsUpdating()
              : m.updateProgramsRowCurrent()
        }
        tone="accent"
        {...keys}
        onClick={() => setOpen((value) => !value)}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="m7 10 3 2-3 2M12 15h5" />
        </svg>
      </IconButton>
      {drawn && <ProgramUpdatesPanel ref={panelRef} view={view} running={running} />}
    </div>
  );
}

function ProgramUpdatesPanel({
  view,
  running,
  ref,
}: {
  view: ProgramUpdatesView;
  running: boolean;
  ref?: React.Ref<HTMLDivElement>;
}) {
  const problem = useProgramUpdates((state) => state.problem);
  const count = offeredCount(view);
  const computers = updateList(view);
  const shownComputers = computers.filter((computer) => !computer.needsInfinitary).length;
  const request = everyOfferedUpdate(view);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-labelledby="program-updates-title"
      data-program-updates-panel=""
      style={{
        position: "absolute",
        top: "calc(100% + 8px)",
        right: 0,
        width: 420,
        maxHeight: "min(70vh, 560px)",
        overflow: "auto",
        background: "var(--bg-2)",
        border: "1px solid var(--line-1)",
        borderRadius: "var(--radius-m)",
        boxShadow: "var(--shadow-2)",
        padding: "14px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 10,
        zIndex: 20,
      }}
    >
      <div>
        <div
          id="program-updates-title"
          style={{ fontSize: "var(--text-base)", fontWeight: 500, color: "var(--fg-1)" }}
        >
          {m.updateProgramsTitle({ count: Math.max(count.computers, shownComputers) })}
        </div>
        <div style={{ fontSize: "var(--text-sm)", color: "var(--fg-2)" }}>
          {count.programs > 0
            ? m.updateProgramsCount({ count: count.programs })
            : running
              ? m.updateProgramsUpdating()
              : m.updateProgramsRowCurrent()}
        </div>
      </div>
      <ProgramUpdatesTable computers={computers} />
      {problem && (
        <div role="alert" style={{ fontSize: "var(--text-sm)", color: "var(--danger)" }}>
          {problem}
        </div>
      )}
      <div
        data-program-update-buttons=""
        style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
      >
        <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
          {m.updateProgramsNotNow()}
        </Button>
        <Button
          size="sm"
          disabled={!request || !canUpdate(view)}
          pending={running && !canUpdate(view)}
          pendingLabel={m.updateProgramsUpdating()}
          onClick={() => {
            if (request) void updatePrograms(request);
          }}
        >
          {m.updateProgramsUpdate()}
        </Button>
      </div>
    </div>
  );
}
