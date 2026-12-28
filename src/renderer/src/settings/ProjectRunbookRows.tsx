import { formatList } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { type ProjectRunbookView, projectRunbookCardId, type RunbookView } from "@shared/runbooks";
import type React from "react";
import { openCardJustRaised } from "../app/cardsReadAgain";
import { useShellStore } from "../app/store";
import { Button } from "../design/core/Button";
import { Switch } from "../design/core/Switch";
import { shortCommit } from "./AutomationFileRule";
import { PolicyLockedLine, PolicyLockedValue, useManagedPolicy } from "./policyLock";
import { ROW_GAP, SETTINGS_QUIET_TEXT } from "./settingRows";

type ProjectBook = RunbookView & { project: ProjectRunbookView };

function bringAddCardForward(id: string): void {
  useShellStore.getState().setView("home");
  void openCardJustRaised(useShellStore.getState, projectRunbookCardId(id)).catch(() => {});
}

/**
 * Settings, Runbooks' open runbook from a project (docs/runbooks.md, "From a
 * project"): the repository and commit it comes from, what waits on the
 * captain, and a change the captain did not merge, each changed file Before
 * and After with Apply, which takes the commit shown.
 */
export function ProjectRunbookLines({
  book,
  saving,
  save,
}: {
  book: RunbookView;
  saving: boolean;
  save: (run: () => Promise<RunbookView[]>) => Promise<unknown>;
}) {
  const policy = useManagedPolicy();
  if (!book.project) return null;
  const own = book as ProjectBook;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: ROW_GAP, marginTop: ROW_GAP }}>
      <span data-runbook-from="" style={QUIET}>
        {own.project.commit
          ? m.settingsRunbooksProjectFrom({
              repository: own.project.repository.name,
              commit: shortCommit(own.project.commit),
            })
          : own.project.repository.name}
      </span>
      {own.project.asking ? <div style={QUIET}>{m.settingsRunbooksProjectAsking()}</div> : null}
      {own.project.replaces ? (
        <div style={QUIET}>{m.settingsRunbooksProjectReplaces({ name: own.project.replaces })}</div>
      ) : null}
      {own.project.panels?.length ? (
        <div style={QUIET} data-runbook-panels="">
          {m.settingsRunbooksProjectPanels({ panels: formatList(own.project.panels) })}
        </div>
      ) : null}
      {own.project.policyOff ? (
        <div data-policy-line="" style={QUIET}>
          {m.settingsRunbooksProjectPolicy()}
          <PolicyLockedLine policy={policy} policyKey="disableRepositorySkills" />
        </div>
      ) : null}
      {own.project.waiting ? <Waiting book={own} saving={saving} save={save} /> : null}
    </div>
  );
}

/** Its switch puts up the add card the first time; the policy that turns projects' runbooks off holds it. */
export function ProjectRunbookSwitch({
  book,
  saving,
  save,
}: {
  book: RunbookView;
  saving: boolean;
  save: (run: () => Promise<RunbookView[]>) => Promise<unknown>;
}) {
  if (book.project?.policyOff)
    return <PolicyLockedValue>{m.settingsPolicyOff()}</PolicyLockedValue>;
  return (
    <Switch
      aria-label={book.name}
      checked={book.enabled}
      disabled={saving}
      onChange={(enabled) =>
        void save(async () => {
          const next = await window.infinitary.settings.setRunbook(book.id, enabled);
          // Settings covers the stage, so the add card this press put up comes forward.
          if (next.find((each) => each.id === book.id)?.project?.asking) {
            bringAddCardForward(book.id);
          }
          return next;
        })
      }
    />
  );
}

/** A change to an added runbook's folder the captain did not merge, with Apply at its commit. */
function Waiting({
  book,
  saving,
  save,
}: {
  book: ProjectBook;
  saving: boolean;
  save: (run: () => Promise<RunbookView[]>) => Promise<unknown>;
}) {
  const waiting = book.project.waiting;
  if (!waiting) return null;
  const commit = shortCommit(waiting.commit);
  return (
    <section
      data-runbook-waiting=""
      aria-label={m.projectFilesApply()}
      style={{ ...BOX, background: "var(--warn-dim)", gap: "var(--space-2)" }}
    >
      <span style={{ color: "var(--fg-1)" }}>
        {waiting.removed
          ? m.settingsRunbooksProjectRemoved({ commit })
          : waiting.more
            ? m.settingsRunbooksProjectAsksMore({ commit })
            : m.settingsRunbooksProjectWaiting({ commit })}
      </span>
      {waiting.files.map((file) => (
        <div key={file.path} data-runbook-file={file.path} style={{ display: "grid", gap: 4 }}>
          <span style={{ color: "var(--fg-1)", fontFamily: "var(--font-mono)" }}>
            {file.change === "add"
              ? m.settingsRunbooksProjectFileAdded({ path: file.path })
              : file.change === "remove"
                ? m.settingsRunbooksProjectFileRemoved({ path: file.path })
                : m.settingsRunbooksProjectFileChanged({ path: file.path })}
          </span>
          {file.before !== undefined || file.after !== undefined ? (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
                gap: "var(--space-3)",
              }}
            >
              <Side title={m.projectFilesBefore()} text={file.before} data="before" />
              <Side title={m.projectFilesAfter()} text={file.after} data="after" />
            </div>
          ) : null}
        </div>
      ))}
      <div>
        <Button
          type="button"
          variant="primary"
          disabled={saving}
          onClick={() =>
            void save(async () => {
              const next = await window.infinitary.settings.applyRunbook(book.id, waiting.commit);
              // Applying a change whose panels ask for more puts the add card up; Settings covers the stage.
              if (next.find((each) => each.id === book.id)?.project?.asking) {
                bringAddCardForward(book.id);
              }
              return next;
            })
          }
        >
          {waiting.more ? m.panelAllow() : m.projectFilesApply()}
        </Button>
      </div>
    </section>
  );
}

export function Side({
  title,
  text,
  data,
}: {
  title: string;
  text: string | undefined;
  data: string;
}) {
  return (
    <div data-runbook-side={data} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span style={{ fontWeight: 500, color: "var(--fg-1)" }}>{title}</span>
      <span
        style={{
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          fontFamily: "var(--font-mono)",
          fontSize: "var(--text-xs)",
          color: "var(--fg-1)",
          maxHeight: 240,
          overflowY: "auto",
        }}
      >
        {text ?? ""}
      </span>
    </div>
  );
}

export const QUIET: React.CSSProperties = {
  fontSize: "var(--text-sm)",
  color: SETTINGS_QUIET_TEXT,
};

export const BOX: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  padding: "var(--space-2) var(--space-3)",
  borderRadius: "var(--radius-s)",
  background: "var(--bg-2)",
  fontSize: "var(--text-sm)",
  color: "var(--fg-2)",
};
