import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { KEPT_ITEM_PREFIX } from "@shared/keptJobs";
import type { Program, ProgramsReading, ProgramsView } from "@shared/programs";
import type React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { useShellStore } from "../app/store";
import { Button, Input, StatusDot } from "../design";
import { useMinute } from "../design/core/useMinute";
import { focusWithRing } from "../design/focus";
import { useInPlaceReveal } from "../design/reveals";
import { settingsPlaceState } from "../plugins/point/settingsPlace";
import { rowStep } from "./panelsWords";
import { useReportOpenItem } from "./reportOnScreen";
import "./programs.css";
import { ageWords, partsWords, programsShown, programTime } from "./programsWords";
import { ROW_GAP, SECTION_GAP, SETTINGS_QUIET_TEXT, SectionLabel } from "./settingRows";

/**
 * Settings → Programs (docs/programs-list.md): every program the installed
 * list found on the person's computers, read only. The last reading shows at
 * once and a fresh one replaces it whole, since a read asks every computer
 * and takes seconds; a read that fails leaves the last one up with its age.
 */
export function ProgramsTab() {
  const [view, setView] = useState<ProgramsView | null>(null);
  const [reading, setReading] = useState(true);
  const [pressed, setPressed] = useState(false);
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [focused, setFocused] = useState<string | null>(null);
  const region = useRef<HTMLElement>(null);
  const titleId = useId();

  const read = async () => {
    setReading(true);
    try {
      setView(await window.infinitary.programs.list("fresh"));
    } catch {
      setView((last) => ({
        installed: true,
        reading: last?.reading ?? null,
        failedAt: Date.now(),
      }));
    } finally {
      setReading(false);
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: one read as the section opens; Refresh asks for the rest
  useEffect(() => {
    let fresh = false;
    void window.infinitary.programs
      .list("held")
      .then((held) => {
        if (!fresh) setView(held);
      })
      // The fresh read beside it says what went wrong.
      .catch(() => {});
    void read().finally(() => {
      fresh = true;
    });
  }, []);

  const refresh = async () => {
    setPressed(true);
    await read();
    setPressed(false);
  };

  const list = view?.reading ?? null;
  const shown = list && programsShown(list, filter);
  const order = shown
    ? [...shown.look, ...shown.groups.flatMap((group) => group.programs)].map(({ id }) => id)
    : [];
  const current = focused !== null && order.includes(focused) ? focused : order[0];
  // Several opened are none in particular.
  const expanded = list?.programs.filter(({ id }) => open.has(id) && order.includes(id)) ?? [];
  const [only] = expanded.length === 1 ? expanded : [];
  useReportOpenItem("jobs-and-programs", only ? { id: only.id, title: only.name } : null);

  const row = (program: Program, look: boolean) => (
    <ProgramRow
      key={program.id}
      program={program}
      reading={list as ProgramsReading}
      look={look}
      open={open.has(program.id)}
      onToggle={() =>
        setOpen((ids) => {
          const next = new Set(ids);
          if (!next.delete(program.id)) next.add(program.id);
          return next;
        })
      }
      face={{
        tabIndex: program.id === current ? 0 : -1,
        onFocus: () => setFocused(program.id),
        onKeyDown: (event) => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          const next = rowStep(event.key, order, program.id);
          if (next === null) return;
          event.preventDefault();
          const to = region.current?.querySelector<HTMLElement>(
            `[data-program="${CSS.escape(next)}"] [data-program-face]`,
          );
          if (to) focusWithRing(to);
        },
      }}
    />
  );

  return (
    <section ref={region} data-programs="" aria-labelledby={titleId} aria-busy={reading}>
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: "var(--space-4)",
          marginBottom: ROW_GAP,
        }}
      >
        <div
          id={titleId}
          style={{ fontSize: "var(--text-md)", fontWeight: 500, color: "var(--fg-1)" }}
        >
          {m.panelSettingsPrograms()}
        </div>
        {list && (
          <div data-programs-count="" style={{ fontSize: "var(--text-sm)", color: "var(--fg-2)" }}>
            {formatNumber(list.count)}
            {" · "}
            {list.to_look_at > 0
              ? m.settingsProgramsToLookAtCount({ count: list.to_look_at })
              : m.settingsProgramsNothingToLookAt()}
          </div>
        )}
      </div>
      <div style={{ display: "flex", gap: "var(--space-2)" }}>
        <Input
          type="search"
          aria-label={m.settingsProgramsFilter()}
          placeholder={m.settingsProgramsFilter()}
          autoComplete="off"
          spellCheck={false}
          data-programs-filter=""
          value={filter}
          onChange={(event) => setFilter(event.currentTarget.value)}
        />
        <Button
          variant="secondary"
          data-programs-refresh=""
          // Never disabled, which would take the keyboard off it for the whole read.
          off={reading}
          aria-busy={reading}
          onClick={() => void refresh()}
          style={{ flex: "none" }}
        >
          {m.settingsProgramsRefresh()}
        </Button>
      </div>
      <ReadLine view={view} reading={reading} />
      {shown && (
        <div data-programs-held={pressed ? "" : undefined} inert={pressed}>
          {shown.unread.length + shown.look.length > 0 && (
            <Group label={m.settingsProgramsToLookAt()}>
              {shown.unread.map((computer) => (
                <li key={computer.id} data-computer={computer.id}>
                  <div data-program-face="" data-computer-unread="">
                    <StatusDot
                      tone="warn"
                      label={m.settingsProgramsToLookAt()}
                      nativeTitle={false}
                    />
                    <span data-program-name="">{computer.name}</span>
                    <span data-program-schedule="">
                      {computer.last_read === null
                        ? m.settingsProgramsNeverRead()
                        : m.settingsProgramsLastSeen({ time: programTime(computer.last_read) })}
                    </span>
                    <span data-program-line="look">
                      {m.settingsProgramsComputerUnread({ why: computer.error ?? "" })}
                    </span>
                  </div>
                </li>
              ))}
              {shown.look.map((program) => row(program, true))}
            </Group>
          )}
          {shown.groups.map((group) => (
            <Group
              key={group.id}
              label={`${group.name} · ${formatNumber(group.programs.length)}`}
              note={group.cannotRead}
            >
              {group.programs.map((program) => row(program, false))}
            </Group>
          ))}
          {order.length === 0 && shown.unread.length === 0 && (
            <p role="status" style={{ marginTop: SECTION_GAP, color: "var(--fg-2)" }}>
              {m.settingsProgramsNoMatch()}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** When the reading up was taken, after what became of a newer one: under way, or failed. */
function ReadLine({ view, reading }: { view: ProgramsView | null; reading: boolean }) {
  const now = useMinute();
  return (
    <div
      data-programs-read=""
      style={{
        // Its room is kept before the first reading, so the list never moves down.
        minHeight: "1lh",
        marginTop: "var(--space-2)",
        fontSize: "var(--text-sm)",
        color: SETTINGS_QUIET_TEXT,
      }}
    >
      <span role="status" style={{ color: "var(--fg-1)" }}>
        {reading ? (
          `${m.settingsProgramsReading()} `
        ) : view?.failedAt != null ? (
          <span data-programs-failed="">
            {m.settingsProgramsFailed({ time: programTime(view.failedAt / 1000) })}{" "}
          </span>
        ) : null}
      </span>
      {view?.reading &&
        m.settingsProgramsLastRead({
          // A reading newer than the last minute's tick is not from the future.
          age: ageWords(view.reading.read_at * 1000, Math.max(now, view.reading.read_at * 1000)),
        })}
    </div>
  );
}

function Group({
  label,
  note,
  children,
}: {
  label: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginTop: SECTION_GAP }}>
      <SectionLabel>{label}</SectionLabel>
      <ul data-programs-list="" aria-label={label}>
        {children}
      </ul>
      {note && (
        <p
          style={{
            margin: "var(--space-2) 0 0",
            fontSize: "var(--text-sm)",
            color: SETTINGS_QUIET_TEXT,
          }}
        >
          {note}
        </p>
      )}
    </div>
  );
}

function ProgramRow({
  program,
  reading,
  look,
  open,
  onToggle,
  face,
}: {
  program: Program;
  reading: ProgramsReading;
  /** Under To look at: it says its computer and what is wrong before what it is for. */
  look: boolean;
  open: boolean;
  onToggle: () => void;
  face: React.ButtonHTMLAttributes<HTMLButtonElement>;
}) {
  const ids = useId();
  const reveal = useInPlaceReveal(open);
  const lastSeen =
    program.last_seen === null
      ? null
      : m.settingsProgramsLastSeen({ time: programTime(program.last_seen) });
  const computer = reading.computers.find((one) => one.id === program.computer)?.name;
  const line = look ? [computer, lastSeen, ...program.problems] : [lastSeen, program.purpose];
  const facts: [label: string, value: string | null, mono?: boolean][] = [
    [m.settingsProgramsPurpose(), look ? program.purpose : null],
    [m.settingsProgramsProject(), program.project],
    [m.settingsProgramsCommand(), program.command, true],
    [m.settingsProgramsLastRun(), program.last_run === null ? null : programTime(program.last_run)],
    [m.settingsProgramsNextRun(), program.next_run === null ? null : programTime(program.next_run)],
    [m.settingsProgramsResult(), program.result],
    [m.settingsProgramsParts(), partsWords(program, reading)],
    [m.settingsProgramsLog(), program.log, true],
    [m.settingsProgramsStop(), program.stop, true],
  ];
  return (
    <li data-program={program.id}>
      <button
        {...face}
        type="button"
        data-program-face=""
        aria-expanded={open}
        aria-controls={`${ids}-details`}
        aria-labelledby={`${ids}-name`}
        aria-describedby={`${ids}-schedule ${ids}-line`}
        onClick={onToggle}
      >
        <StatusDot
          tone={look ? "warn" : lastSeen ? "idle" : "ok"}
          label={look ? m.settingsProgramsToLookAt() : (lastSeen ?? m.settingsProgramsFine())}
          nativeTitle={false}
        />
        <span data-program-name="" id={`${ids}-name`}>
          {program.name}
        </span>
        <span data-program-schedule="" id={`${ids}-schedule`}>
          {program.schedule}
        </span>
        <span data-program-line={look ? "look" : ""} id={`${ids}-line`}>
          {line.filter(Boolean).join(" · ")}
        </span>
      </button>
      {open && (
        <dl
          id={`${ids}-details`}
          data-program-details=""
          data-in-place-reveal={reveal ? "drift" : undefined}
        >
          {facts.map(
            ([label, value, mono]) =>
              value && (
                <Fact key={label} label={label} mono={mono}>
                  {value}
                </Fact>
              ),
          )}
          {program.kept_job && (
            <Fact label={m.settingsAutomationKeptTitle()}>
              <Button
                variant="secondary"
                size="sm"
                data-program-kept=""
                onClick={() =>
                  useShellStore.setState(
                    settingsPlaceState({
                      section: "automation",
                      item: `${KEPT_ITEM_PREFIX}${program.kept_job}`,
                    }),
                  )
                }
              >
                {m.settingsProgramsShowKept()}
              </Button>
            </Fact>
          )}
        </dl>
      )}
    </li>
  );
}

function Fact({
  label,
  mono,
  children,
}: {
  label: string;
  mono?: boolean;
  children: React.ReactNode;
}) {
  return (
    <>
      <dt>{label}</dt>
      <dd data-mono={mono ? "" : undefined}>{children}</dd>
    </>
  );
}
