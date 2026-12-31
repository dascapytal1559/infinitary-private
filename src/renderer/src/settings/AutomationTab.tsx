import type { AutomationRule, AutomationSave } from "@shared/automation";
import {
  automationDateWords,
  automationLooksFailingWords,
  automationNextShort,
  automationRuleTitle,
  automationStateWords,
  automationWhenWords,
  automationZoneOf,
} from "@shared/automationWords";
import { FACT_GAP } from "@shared/factGap";
import * as m from "@shared/i18n/messages.generated";
import type { ProjectView } from "@shared/tasks";
import type React from "react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useCommandKeys } from "../app/keyHints";
import { useShellStore } from "../app/store";
import { Button } from "../design";
import { focusWithRing } from "../design/focus";
import { appReadExecutor } from "../plugins/reads/appExecutor";
import { AutomationHistory } from "./AutomationHistory";
import { AutomationNotes } from "./AutomationNotes";
import { AutomationSetup } from "./AutomationSetup";
import { PAUSE_ALL, useAutomationRules } from "./automationPresses";
import {
  AUTOMATION_SHEET_WORDS,
  automationRuleLine,
  automationRunbookName,
  automationRunbookNote,
  automationScheduleWords,
  automationStoppedNote,
  blankForm,
  formOf,
} from "./automationWords";
import { KEPT_ITEM_PREFIX, KeptJobEntry, keptEntry, useKeptJobs } from "./KeptRunning";
import {
  AskAboutThis,
  EntryHead,
  type ListEntry,
  type ListGroup,
  type ListMark,
  ListPage,
  Mark,
  useOpenEntry,
} from "./ListPage";
import { SettingError } from "./settingRows";

/** The parts of a saved automation's page past its header, one at a time. */
type Part = "setup" | "history" | "notes";
const PARTS: readonly Part[] = ["setup", "history", "notes"];

/** How many rules the overview names as next to run. */
const NEXT_SHOWN = 5;

/**
 * Settings → Automation (docs/automation.md): the schedules Firstmate runs,
 * as rules, on the list page Settings' registries share (docs/renderer.md,
 * "List pages"). The list holds the failing rules first, then the rest, then
 * the jobs kept running; an open rule is its page: its state in the header,
 * then Setup, History and Notes in tabs (docs/automation.md, "The
 * automation's page"). The same rules are made by asking Firstmate, and the
 * Automation panel opens a rule's page here (`settingsItem`). A computer that
 * controls Firstmate on another shows and changes the same rules, which run
 * over there.
 */
export function AutomationTab() {
  const saved = useAutomationRules();
  const { rules, failed } = saved;
  const [find, setFind] = useState("");
  const [open, setOpen] = useOpenEntry("automation");
  // The tab shown, kept here so a save, which draws the page anew, keeps it.
  const [part, setPart] = useState<Part>("setup");
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const kept = useKeptJobs();
  const arrival = useShellStore((s) =>
    s.settingsItem?.section === "automation" ? s.settingsItem.item : null,
  );
  // An entry a panel row or a card opened, whose first control takes the keyboard once drawn.
  const [landing, setLanding] = useState<string | null>(null);
  const entryRef = useRef<HTMLDivElement>(null);

  useEffect(
    () =>
      appReadExecutor().subscribe(
        "projects.list",
        {},
        {
          onValue: (value) =>
            setProjects((value as ProjectView[]).filter((project) => !project.archived)),
          onError: () => {},
        },
      ),
    [],
  );

  // `useOpenEntry` opens the arrival; here it is put in sight with nothing found over it.
  useEffect(() => {
    if (arrival === null) return;
    setFind("");
    setPart("setup");
    setLanding(arrival);
  }, [arrival]);

  const choose = (id: string | null) => {
    setPart("setup");
    setOpen(id);
  };

  const current = rules?.find((rule) => rule.id === open);
  const job = open?.startsWith(KEPT_ITEM_PREFIX)
    ? kept.jobs?.find((one) => `${KEPT_ITEM_PREFIX}${one.id}` === open)
    : undefined;

  // A rule lands in its Setup, a kept job on its Check, once the list read holds it.
  useEffect(() => {
    if (landing === null) return;
    const toJob = landing.startsWith(KEPT_ITEM_PREFIX);
    if (!(toJob ? job : current)) {
      if (toJob ? kept.jobs !== null : rules !== null) setLanding(null);
      return;
    }
    setLanding(null);
    const first = entryRef.current?.querySelector<HTMLElement>(
      toJob ? "[data-kept-check]" : "input, select, textarea",
    );
    if (first) focusWithRing(first);
  }, [landing, current, job, rules, kept.jobs]);

  const words = find.trim().toLocaleLowerCase();
  const shown = (rules ?? []).filter(
    (rule) =>
      !words ||
      `${rule.name ?? ""} ${rule.prompt}`.toLocaleLowerCase().includes(words) ||
      automationWhenWords(rule.spec, rule).toLocaleLowerCase().includes(words),
  );
  const jobs = (kept.jobs ?? []).filter(
    (one) => !words || `${one.label} ${one.computerName}`.toLocaleLowerCase().includes(words),
  );
  // Its page says why a press was not made while open; once another is picked, only its row can.
  const entryOf = (rule: AutomationRule): ListEntry => {
    const refused = rule.id === open ? undefined : saved.errors?.[rule.id];
    const entry = ruleEntry(rule);
    return refused ? { ...entry, line: { wordings: [refused], look: true } } : entry;
  };
  const groups: ListGroup[] = [
    {
      id: "to-look-at",
      name: m.settingsProgramsToLookAt(),
      entries: shown.filter((rule) => rule.failing).map(entryOf),
    },
    {
      id: "rules",
      name: m.settingsAutomationRules(),
      entries: shown.filter((rule) => !rule.failing).map(entryOf),
    },
    { id: "kept", name: m.settingsAutomationKeptTitle(), entries: jobs.map(keptEntry) },
  ].filter((group) => group.entries.length > 0);
  const count = (rules?.length ?? 0) + (kept.jobs?.length ?? 0);
  const running = (rules ?? []).some((rule) => rule.state === "enabled");

  const pauseAllKeys = useCommandKeys("automation.pause-all");
  // What was sent or made while its page was shown goes on to what the home made of it.
  const openNow = useRef(open);
  openNow.current = open;
  const follow = (from: string, to: string | null) => {
    if (openNow.current === from) setOpen(to);
  };
  const save = async (request: AutomationSave, when: string | undefined) => {
    const id = await saved.saveRule(request, when);
    if (id) follow(request.id ?? "new", id);
  };
  // The page leaves at the press but stays picked until the rule is gone, so a refusal brings it back.
  const remove = async (id: string) => {
    if (await saved.remove(id)) follow(id, null);
  };

  const sheet = (rule: AutomationRule | undefined) => (
    <Sheet
      // Drawn anew once a save or Turn on is made; Pause and Resume keep its unsaved edits.
      key={
        rule
          ? `${rule.id}-${rule.revision}-${rule.state === "paused" ? "enabled" : rule.state}`
          : "new"
      }
      rule={rule}
      projects={projects}
      part={rule ? part : "setup"}
      onPart={setPart}
      onSave={save}
      {...(rule
        ? {
            error: saved.errors?.[rule.id],
            onSetState: (change: "pause" | "resume") => void saved.setState(rule.id, change),
            onDelete: () => void remove(rule.id),
            onApplied: (applied: AutomationRule | null) => {
              follow(rule.id, applied && rule.id);
              void saved.refresh();
            },
          }
        : {})}
    />
  );

  return (
    <ListPage
      id="automation"
      title={m.panelSettingsAutomation()}
      groups={groups}
      empty={
        rules === null
          ? undefined
          : words
            ? m.settingsAutomationNoMatch()
            : m.settingsAutomationEmpty()
      }
      find={{
        // No count stands in for one that is not known yet.
        label: rules ? m.settingsAutomationFind({ count }) : m.panelSettingsAutomation(),
        value: find,
        onChange: setFind,
      }}
      action={{
        label: m.settingsAutomationNew(),
        icon: <PlusGlyph />,
        onPress: () => choose("new"),
        attributes: { "data-automation-new": "" },
      }}
      status={
        <>
          <SettingError error={saved.errors?.[PAUSE_ALL]} />
          {failed && <SettingError error={m.settingsAutomationUnreadable()} />}
          {kept.unreadable && <SettingError error={m.settingsAutomationKeptUnreadable()} />}
        </>
      }
      open={open}
      onOpen={choose}
      entry={
        open === "new" || current || job ? (
          <div ref={entryRef}>
            {open === "new" ? (
              sheet(undefined)
            ) : current ? (
              sheet(current)
            ) : job ? (
              <KeptJobEntry job={job} kept={kept} />
            ) : null}
          </div>
        ) : null
      }
      overview={
        rules === null
          ? null
          : {
              title: m.settingsAutomationCount({ count }),
              lines: (
                <>
                  <p>{m.settingsAutomationDescription()}</p>
                  <div data-automation-overview-actions="" style={OVERVIEW_ACTIONS}>
                    <Button variant="secondary" size="sm" onClick={() => choose("new")}>
                      <PlusGlyph />
                      {m.settingsAutomationNew()}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!running}
                      onClick={() => void saved.pauseAll()}
                      {...pauseAllKeys}
                      data-automation-pause-all
                    >
                      {m.settingsAutomationPauseAll()}
                    </Button>
                  </div>
                </>
              ),
              sections: [{ title: m.settingsProgramsNextToRun(), entries: nextToRun(rules) }],
            }
      }
    />
  );
}

const OVERVIEW_ACTIONS: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "var(--space-2)",
  marginTop: 14,
};

function markOf(rule: AutomationRule): ListMark {
  if (rule.failing) return "look";
  return rule.state === "enabled" ? "on" : "off";
}

function ruleEntry(rule: AutomationRule): ListEntry {
  const line = automationRuleLine(rule);
  if (rule.runbook) {
    const from = m.settingsAutomationComesWith({
      runbook: automationRunbookName(rule.runbook),
    });
    line.wordings = [`${line.wordings[0]}${FACT_GAP}${from}`, ...line.wordings];
  }
  return {
    id: rule.id,
    name: automationRuleTitle(rule),
    mark: markOf(rule),
    line,
    attributes: { "data-automation-row": rule.id },
  };
}

/** The running rules that run soonest, each with when on this computer's clock and its schedule. */
function nextToRun(rules: readonly AutomationRule[]): ListEntry[] {
  return rules
    .filter((rule) => rule.state === "enabled" && !rule.failing && rule.nextFire !== null)
    .sort((a, b) => (a.nextFire ?? 0) - (b.nextFire ?? 0))
    .slice(0, NEXT_SHOWN)
    .map((rule) => ({
      id: rule.id,
      name: automationRuleTitle(rule),
      mark: markOf(rule),
      line: {
        wordings: [`${automationNextShort(rule)}${FACT_GAP}${automationScheduleWords(rule)}`],
      },
    }));
}

const PART_WORDS: Record<Part, () => string> = {
  setup: () => m.settingsAutomationSetup(),
  history: () => m.settingsAutomationHistory(),
  notes: () => m.settingsAutomationNotes(),
};

/**
 * One automation's page: the header with its name, state, schedule, next
 * run and Pause or Resume; one note under it; then Setup, History and Notes
 * in tabs. A new automation, not saved yet, has Setup alone. Every tab stays
 * drawn while hidden, so unsaved edits in Setup or Notes survive a switch.
 */
function Sheet({
  rule,
  projects,
  part,
  error,
  onPart,
  onSetState,
  onSave,
  onDelete,
  onApplied,
}: {
  rule: AutomationRule | undefined;
  projects: readonly ProjectView[];
  part: Part;
  /** Why Pause, Resume or Delete was not made. */
  error?: string | undefined;
  onPart: (part: Part) => void;
  onSetState?: (change: "pause" | "resume") => void;
  onSave: (request: AutomationSave, when: string | undefined) => Promise<void>;
  onDelete?: () => void;
  onApplied?: (rule: AutomationRule | null) => void;
}) {
  const ids = useId();
  // A brought rule has no Setup: its runbook owns it (docs/automation.md, "Rules a runbook brings").
  const parts = rule?.runbook?.brought ? PARTS.filter((one) => one !== "setup") : PARTS;
  const shownPart = !rule ? "setup" : parts.includes(part) ? part : "history";
  const setup = (
    <AutomationSetup
      initial={rule ? formOf(rule) : blankForm()}
      rule={rule}
      projects={projects}
      onSave={onSave}
      onDelete={onDelete}
      onApplied={onApplied}
    />
  );
  return (
    <section
      aria-label={rule ? automationRuleTitle(rule) : m.settingsAutomationNew()}
      data-automation-sheet={rule?.id ?? "new"}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-3)",
          paddingBottom: "var(--space-3)",
        }}
      >
        <Header rule={rule} onSetState={onSetState} />
        <SettingError error={error} />
        <NoteSlot rule={rule} />
      </div>
      {rule ? (
        <>
          <PartTabs ids={ids} parts={parts} part={shownPart} onPart={onPart} />
          {parts.map((one) => (
            <div
              key={one}
              id={`${ids}-panel-${one}`}
              role="tabpanel"
              aria-labelledby={`${ids}-tab-${one}`}
              data-automation-part={one}
              style={{ paddingTop: 18, display: one === shownPart ? "block" : "none" }}
            >
              {one === "setup" ? (
                setup
              ) : one === "history" ? (
                <AutomationHistory id={rule.id} file={rule.source?.md} />
              ) : (
                <AutomationNotes rule={rule} />
              )}
            </div>
          ))}
        </>
      ) : (
        setup
      )}
    </section>
  );
}

/** The name as the title; the state with its mark, the schedule, the next run and who set it up. */
function Header({
  rule,
  onSetState,
}: {
  rule: AutomationRule | undefined;
  onSetState: ((change: "pause" | "resume") => void) | undefined;
}) {
  const nextFire = rule?.state === "enabled" && !rule.failing ? rule.nextFire : null;
  return (
    <EntryHead
      name={rule ? automationRuleTitle(rule) : m.settingsAutomationNew()}
      state={
        rule && (
          <>
            <Mark mark={markOf(rule)} />
            <span data-automation-state="">
              <span style={{ color: rule.failing ? "var(--danger)" : "var(--fg-1)" }}>
                {automationStateWords(rule)}
              </span>
              {FACT_GAP}
              {automationScheduleWords(rule)}
              {nextFire !== null && (
                <>
                  {FACT_GAP}
                  {m.settingsAutomationNextRun()}{" "}
                  <span style={{ fontFamily: "var(--font-mono)" }}>
                    {automationDateWords(nextFire, automationZoneOf(rule.spec))}
                  </span>
                </>
              )}
              {/* A rule from a repository's files names its file in Setup instead. */}
              {!rule.captainRequested && !rule.source && (
                <>
                  {FACT_GAP}
                  {m.settingsAutomationSetUpByFirstMate()}
                </>
              )}
            </span>
          </>
        )
      }
      actions={
        rule && (
          <>
            <AskAboutThis name={automationRuleTitle(rule)} />
            {(rule.state === "enabled" || rule.state === "paused") && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => onSetState?.(rule.state === "enabled" ? "pause" : "resume")}
                data-automation-toggle
              >
                {rule.state === "enabled"
                  ? m.settingsAutomationPause()
                  : m.settingsAutomationResume()}
              </Button>
            )}
          </>
        )
      }
    />
  );
}

/** The one note under the header: why a rule gets nothing new, a lost integration, or a draft. */
function NoteSlot({ rule }: { rule: AutomationRule | undefined }) {
  const drafting = rule === undefined || rule.state === "draft";
  if (rule?.failing) {
    const [since, answer] = automationLooksFailingWords(rule.failing);
    return (
      <div
        data-automation-failing
        role="status"
        style={{
          ...NOTE_BOX,
          background: "var(--danger-dim)",
          color: "var(--fg-1)",
        }}
      >
        <span>{since}</span>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: "var(--text-xs)" }}>{answer}</span>
      </div>
    );
  }
  if (rule?.stopped) {
    return (
      <div data-automation-stopped role="status" style={NOTE_BOX}>
        {automationStoppedNote(rule)}
      </div>
    );
  }
  if (rule?.runbook) {
    return (
      <div
        data-automation-brought={rule.runbook.brought ? "" : undefined}
        data-automation-tied={rule.runbook.brought ? undefined : ""}
        role="status"
        style={NOTE_BOX}
      >
        {automationRunbookNote(rule.runbook)}
      </div>
    );
  }
  if (drafting) {
    return (
      <div data-automation-draft-note role="status" style={NOTE_BOX}>
        {AUTOMATION_SHEET_WORDS.draftNote}
      </div>
    );
  }
  return null;
}

const NOTE_BOX: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  padding: "var(--space-2) var(--space-3)",
  borderRadius: "var(--radius-s)",
  background: "var(--bg-2)",
  fontSize: "var(--text-sm)",
  color: "var(--fg-2)",
};

/** Setup, History and Notes as one Tab stop, moved between with the arrow keys, Home and End. */
function PartTabs({
  ids,
  parts,
  part,
  onPart,
}: {
  ids: string;
  parts: readonly Part[];
  part: Part;
  onPart: (part: Part) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key) || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    const at = parts.indexOf(part);
    const to =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? parts.length - 1
          : (at + (event.key === "ArrowRight" ? 1 : -1) + parts.length) % parts.length;
    const next = parts[to] ?? part;
    onPart(next);
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
  };
  return (
    <div
      ref={list}
      role="tablist"
      aria-label={m.settingsAutomationTitle()}
      onKeyDown={onKeyDown}
      style={{
        display: "flex",
        gap: "var(--space-3)",
        borderBottom: "1px solid var(--line-1)",
      }}
    >
      {parts.map((one) => {
        const chosen = one === part;
        return (
          <button
            key={one}
            id={`${ids}-tab-${one}`}
            type="button"
            role="tab"
            aria-selected={chosen}
            aria-controls={`${ids}-panel-${one}`}
            tabIndex={chosen ? 0 : -1}
            data-automation-tab={one}
            onClick={() => onPart(one)}
            style={{
              padding: "var(--space-2) 0",
              marginBottom: -1,
              border: 0,
              borderBottom: `2px solid ${chosen ? "var(--accent)" : "transparent"}`,
              background: "transparent",
              fontFamily: "var(--font-ui)",
              fontSize: "var(--text-sm)",
              color: chosen ? "var(--fg-1)" : "var(--fg-3)",
              cursor: chosen ? "default" : "pointer",
            }}
          >
            {PART_WORDS[one]()}
          </button>
        );
      })}
    </div>
  );
}

function PlusGlyph() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}
