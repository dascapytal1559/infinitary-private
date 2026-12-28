import type { PanelKnowledgeCollections } from "@infinitary/contracts";
import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { KnowledgeDirectionChange } from "@shared/knowledge";
import { DIRECTION_TITLE_MAX } from "@shared/knowledge";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { DirectionNote } from "../../../panels/knowledge/browserSlots";
import { Markdown } from "../../../panels/knowledge/markdown";
import * as words from "../../../panels/knowledge/messages.generated";
import { Button, focusWithRing } from "../design";

/**
 * The rule editor of Settings → Knowledge (docs/knowledge.md, "Settings →
 * Knowledge"): New rule, Edit and Retire send the one change channel the first
 * mate's app_change also uses; the core stamps a window's change as heard from
 * the captain, and `expectedRevision` refuses a rule that moved meanwhile.
 */

/**
 * What a person reads when Save or Retire is refused. The core's refusal is
 * English written for the first mate, so the window words its own from what
 * it reads again: the task Keep until names, then the rule as it is now.
 */
export async function refusalWords(
  change: KnowledgeDirectionChange,
  caught: unknown,
): Promise<string> {
  const worded = await refusalCause(change).catch(() => undefined);
  if (worded) return worded;
  console.warn("[knowledge] a rule change was refused:", caught);
  return m.settingsKnowledgeRefusedOther();
}

async function refusalCause(change: KnowledgeDirectionChange): Promise<string | undefined> {
  const named = change.op === "retire" ? undefined : change.until?.task;
  if (named) {
    const [task] = await window.infinitary.plugins.read("tasks.keys", { keys: [named] });
    if (!task) return m.settingsKnowledgeRefusedNoTask({ task: named });
    if (task.status !== "open" && task.status !== "active")
      return m.settingsKnowledgeRefusedClosedTask({ task: task.key });
  }
  if (change.op === "add") return undefined;
  const now = await window.infinitary.plugins.read("knowledge.direction", { id: change.id });
  const moved =
    now.state === "missing" ||
    (now.state === "ready" &&
      (now.direction.retired || now.direction.revision !== change.expectedRevision));
  return moved ? m.settingsKnowledgeRefusedChanged() : undefined;
}

const EVERYWHERE = "everywhere";
const FIRST_MATE_ONLY = "captain";

type Scopes = Extract<PanelKnowledgeCollections, { state: "ready" }>["collections"];

const field = { display: "flex", flexDirection: "column", gap: "var(--space-1)" } as const;
const input = {
  fontFamily: "var(--font-ui)",
  fontSize: "var(--text-sm)",
  color: "var(--fg-1)",
  background: "var(--surface-input)",
  border: "1px solid var(--line-1)",
  borderRadius: "var(--radius-m)",
  padding: "var(--space-1) var(--space-2)",
  minWidth: 0,
} as const;
const label = { color: "var(--fg-3)", fontSize: "var(--text-xs)" } as const;

export function DirectionEditor({
  note,
  scopes,
  onDone,
}: {
  note: DirectionNote | null;
  scopes: Scopes;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(note?.title ?? "");
  const [scope, setScope] = useState(note?.scope ?? FIRST_MATE_ONLY);
  const [until, setUntil] = useState(note?.until?.key ?? "");
  const [text, setText] = useState(note?.text ?? "");
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const root = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const first = root.current?.querySelector<HTMLElement>("input, textarea");
    if (first) focusWithRing(first);
  }, []);

  const scopeOptions = [
    { value: FIRST_MATE_ONLY, name: words.knowledgePanelDirectionsEverywhere() },
    { value: EVERYWHERE, name: words.knowledgePanelScopeEverywhere() },
    ...scopes
      .filter((item) => !item.private)
      .map((item) => ({ value: item.scope, name: item.name })),
  ];
  if (!scopeOptions.some((option) => option.value === scope))
    scopeOptions.push({ value: scope, name: note?.scopeName ?? scope });

  const save = async () => {
    setError(null);
    setSaving(true);
    const why = reason.trim() || m.settingsKnowledgeNoteDefault();
    const heldTitle = title.trim();
    const task = until.trim();
    // A rule keeps its task when Keep until is left as it was: the core
    // refuses a closed task only when a change names one, so a rule whose
    // task closed without meeting it still saves.
    const keptTask = task !== "" && task === note?.until?.key;
    const change: KnowledgeDirectionChange = note
      ? {
          op: "revise",
          id: note.id,
          text: text.trim(),
          ...(heldTitle ? { title: heldTitle } : {}),
          scope,
          ...(keptTask ? {} : { until: task ? { task } : null }),
          expectedRevision: note.revision,
          reason: why,
        }
      : {
          op: "add",
          text: text.trim(),
          ...(heldTitle ? { title: heldTitle } : {}),
          scope,
          ...(task ? { until: { task } } : {}),
          reason: why,
        };
    try {
      await window.infinitary.knowledge.setDirection(change);
      onDone();
    } catch (caught) {
      setError(await refusalWords(change, caught));
      setSaving(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    onDone();
  };

  return (
    <form
      ref={root}
      data-knowledge-editor=""
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() && !saving) void save();
      }}
      style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}
    >
      <label style={field}>
        <span style={label}>
          {m.settingsKnowledgeRuleTitle()}{" "}
          <span data-knowledge-title-count="">
            {m.settingsKnowledgeTitleCount({
              count: formatNumber(title.length),
              max: formatNumber(DIRECTION_TITLE_MAX),
            })}
          </span>
        </span>
        <input
          style={input}
          value={title}
          maxLength={DIRECTION_TITLE_MAX}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label style={field}>
        <span style={label}>{m.settingsKnowledgeWhoReads()}</span>
        <select
          style={input}
          data-knowledge-editor-scope=""
          value={scope}
          onChange={(event) => setScope(event.target.value)}
        >
          {scopeOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.name}
            </option>
          ))}
        </select>
      </label>
      <label style={field}>
        <span style={label}>{m.settingsKnowledgeUntil()}</span>
        <input
          style={input}
          value={until}
          placeholder={m.settingsKnowledgeUntilPlaceholder()}
          onChange={(event) => setUntil(event.target.value)}
        />
      </label>
      <div style={field}>
        <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
          <span style={{ ...label, flex: 1 }}>{m.settingsKnowledgeRuleText()}</span>
          <Button
            variant={preview ? "ghost" : "secondary"}
            size="sm"
            aria-pressed={!preview}
            onClick={() => setPreview(false)}
          >
            {m.settingsKnowledgeWrite()}
          </Button>
          <Button
            variant={preview ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={preview}
            data-knowledge-preview=""
            onClick={() => setPreview(true)}
          >
            {m.settingsKnowledgePreview()}
          </Button>
        </div>
        {preview ? (
          <div data-knowledge-editor-preview="" style={{ ...input, minHeight: 140 }}>
            <Markdown source={text} />
          </div>
        ) : (
          <textarea
            style={{ ...input, minHeight: 140, resize: "vertical" }}
            aria-label={m.settingsKnowledgeRuleText()}
            value={text}
            maxLength={4000}
            onChange={(event) => setText(event.target.value)}
          />
        )}
      </div>
      <label style={field}>
        <span style={label}>{m.settingsKnowledgeNote()}</span>
        <input
          style={input}
          value={reason}
          maxLength={400}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      {error ? (
        <p
          role="alert"
          data-knowledge-editor-error=""
          style={{ color: "var(--danger)", margin: 0 }}
        >
          {error}
        </p>
      ) : null}
      <div style={{ display: "flex", gap: "var(--space-2)" }}>
        <Button type="submit" variant="primary" size="sm" disabled={!text.trim() || saving}>
          {m.settingsKnowledgeSave()}
        </Button>
        <Button variant="ghost" size="sm" onClick={onDone}>
          {m.settingsKnowledgeCancel()}
        </Button>
      </div>
    </form>
  );
}

/**
 * Retire, then an inline question: Retire sends it, Keep leaves the rule as it
 * is. Each step takes away the button that was pressed, and Settings has no
 * lost-focus landing, so focus is placed every time: the question opens on
 * Keep, so a second Enter never retires; Keep goes back to Retire; a refusal
 * leaves the question as it is; and once the rule is retired, `onRetired`
 * lands it, since the page then draws neither Edit nor Retire.
 */
export function DirectionRetire({
  note,
  onRetired,
}: {
  note: DirectionNote;
  onRetired?: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = useRef<HTMLSpanElement>(null);
  const retireButton = useRef<HTMLButtonElement>(null);
  const kept = useRef(false);
  useEffect(() => {
    if (asking || !kept.current) return;
    kept.current = false;
    retireButton.current?.focus();
  }, [asking]);
  const retire = async () => {
    setError(null);
    const change: KnowledgeDirectionChange = {
      op: "retire",
      id: note.id,
      expectedRevision: note.revision,
      reason: m.settingsKnowledgeNoteDefault(),
    };
    try {
      await window.infinitary.knowledge.setDirection(change);
      // The question may already be gone, when the page read the rule
      // retired first; a control the person moved to meanwhile keeps focus.
      const active = document.activeElement;
      const held = !active || active === document.body || ask.current?.contains(active) === true;
      if (held) onRetired?.();
      setAsking(false);
    } catch (caught) {
      setError(await refusalWords(change, caught));
    }
  };
  if (!asking) {
    return (
      <Button
        ref={retireButton}
        variant="ghost"
        size="sm"
        data-knowledge-retire=""
        onClick={() => setAsking(true)}
      >
        {m.settingsKnowledgeRetire()}
      </Button>
    );
  }
  return (
    <span
      ref={ask}
      data-knowledge-retire-ask=""
      style={{
        display: "inline-flex",
        gap: "var(--space-2)",
        flexWrap: "wrap",
        alignItems: "center",
      }}
    >
      <span>{m.settingsKnowledgeRetireAsk()}</span>
      <Button
        variant="danger"
        size="sm"
        data-knowledge-retire-confirm=""
        onClick={() => void retire()}
      >
        {m.settingsKnowledgeRetire()}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        autoFocus
        onClick={() => {
          kept.current = true;
          setAsking(false);
        }}
      >
        {m.settingsKnowledgeKeep()}
      </Button>
      {error ? <span role="alert">{error}</span> : null}
    </span>
  );
}
