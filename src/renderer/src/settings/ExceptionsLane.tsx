import type { PanelKnowledgeCollections, PanelKnowledgeDirectionRow } from "@infinitary/contracts";
import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { DIRECTION_TITLE_MAX, type KnowledgeDirectionChange } from "@shared/knowledge";
import { findNamedOffering, offeringKey, type SlotModelView } from "@shared/modelSlots";
import { cutText } from "@shared/textCut";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Button, focusWithRing } from "../design";
import { refusalWords } from "./KnowledgeDirectionEditor";
import { useAllDirections, useKnowledgeRead } from "./knowledgeReads";
import { chipDisplayParts } from "./levelDrops";
import "./exceptions.css";

/**
 * The Models board's Exceptions lane (docs/knowledge.md, "Exceptions"): each
 * standing direction that names a model, added, changed and removed through
 * the direction change channel, so a change here is the person's own. The
 * app does not match work to these; the first mate names the rule's model.
 */

/** A direction without a project: the first mate alone reads it, in every project. */
const EVERY_PROJECT = "captain";

/**
 * The personal runbook that says a persona runs on the model its own file
 * names; the lane says so only while it is on, so the page stays true.
 */
const PERSONA_RUNBOOK = "persona";

export type Exception = PanelKnowledgeDirectionRow & { model: string };

/** Every current direction that names a model, or null while Knowledge gives none. */
export function useExceptions(): Exception[] | null {
  const read = useAllDirections("all", "");
  if (read?.state !== "ready") return null;
  return read.rows.filter((row): row is Exception => Boolean(row.model));
}

function usePersonaLine(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    const ask = () =>
      void window.infinitary.settings
        .getRunbooks()
        .then((books) => {
          if (live)
            setOn(
              books.some(
                (book) => book.id === PERSONA_RUNBOOK && book.source === "personal" && book.enabled,
              ),
            );
        })
        .catch(() => {});
    ask();
    const stop = window.infinitary.events.on((event) => {
      if (event.type === "runbooks_changed") ask();
    });
    return () => {
      live = false;
      stop();
    };
  }, []);
  return on;
}

/** The spent marks as the newest quota reading leaves them; the board's own view otherwise. */
function useSpent(models: readonly SlotModelView[]): ReadonlyMap<string, SlotModelView["spent"]> {
  const [fresh, setFresh] = useState<readonly SlotModelView[] | null>(null);
  useEffect(() => {
    let live = true;
    const stop = window.infinitary.quota.onSnapshot(() => {
      void window.infinitary.models
        .slots()
        .then((view) => {
          if (live) setFresh([...view.models, ...view.byName]);
        })
        .catch(() => {});
    });
    return () => {
      live = false;
      stop();
    };
  }, []);
  return new Map((fresh ?? models).map((row) => [offeringKey(row), row.spent]));
}

/** A rule's name as the lane shows it: its title, or its first words on one line. */
function nameOf(row: Exception): string {
  if (row.title) return row.title;
  const line = row.text.replace(/\s+/g, " ");
  return line.length > DIRECTION_TITLE_MAX ? `${cutText(line, DIRECTION_TITLE_MAX - 1)}…` : line;
}

function ModelFace({ model, name }: { model: SlotModelView | undefined; name: string }) {
  if (!model) return <span className="fm-exc-model fm-models-mono">{name}</span>;
  const parts = chipDisplayParts(model);
  return (
    <span className="fm-exc-model">
      <span>{parts.provider}</span>
      <span className="fm-models-chip-label">{parts.label}</span>
    </span>
  );
}

export function ExceptionsLane({
  exceptions,
  models,
  byName,
}: {
  exceptions: readonly Exception[];
  models: readonly SlotModelView[];
  byName: readonly SlotModelView[];
}) {
  /** The id of the rule being edited, "" for a new one, null with no form open. */
  const [editing, setEditing] = useState<string | null>(null);
  const persona = usePersonaLine();
  const all = [...models, ...byName];
  const spent = useSpent(all);
  const addButton = useRef<HTMLButtonElement>(null);
  const lane = useRef<HTMLDivElement>(null);
  const returnTo = useRef<string | null>(null);

  useEffect(() => {
    if (editing !== null || returnTo.current === null) return;
    const edit = lane.current?.querySelector<HTMLElement>(
      `[data-exception-edit="${CSS.escape(returnTo.current)}"]`,
    );
    returnTo.current = null;
    (edit ?? addButton.current)?.focus();
  }, [editing]);

  const close = () => {
    returnTo.current = editing;
    setEditing(null);
  };

  const noteFor = (model: SlotModelView | undefined): string | null => {
    if (!model) return m.settingsExceptionsNotServed();
    const out = spent.get(offeringKey(model));
    if (out)
      return out.resetsAt === undefined
        ? m.settingsExceptionsSpentUnknown()
        : m.settingsExceptionsSpent({
            time: formatDateTime(out.resetsAt, { dateStyle: "medium", timeStyle: "short" }),
          });
    return model.slots.length === 0 ? m.settingsExceptionsNoLevel() : null;
  };

  const form = (row: Exception | null) => <ExceptionForm row={row} models={all} onDone={close} />;

  return (
    <div ref={lane} className="fm-models-lane" data-slot-group="exceptions">
      <div className="fm-models-lane-head">
        <span className="fm-models-label">{m.settingsExceptionsHeading()}</span>
        <span className="fm-models-hint">{m.settingsExceptionsHint()}</span>
        <Button
          ref={addButton}
          variant="ghost"
          size="sm"
          aria-expanded={editing === ""}
          onClick={() => setEditing("")}
        >
          {m.settingsExceptionsAdd()}
        </Button>
      </div>
      <ul className="fm-exc-rows">
        {persona && (
          <li className="fm-exc-row fm-models-hint" data-exception-persona="">
            {m.settingsExceptionsPersona()}
          </li>
        )}
        {exceptions.map((row) => {
          if (editing === row.id)
            return (
              <li key={row.id} className="fm-exc-row">
                {form(row)}
              </li>
            );
          const model = findNamedOffering(row.model, all);
          const note = noteFor(model);
          return (
            <li key={row.id} className="fm-exc-row" data-exception={row.id}>
              <span className="fm-exc-what">
                <span className="fm-exc-name">{nameOf(row)}</span>
                <span className="fm-models-hint">
                  {row.text === row.title ? "" : `${row.text} · `}
                  {row.scope === EVERY_PROJECT ? m.settingsExceptionsEveryProject() : row.scopeName}
                </span>
                {note && <span className="fm-exc-note">{note}</span>}
              </span>
              <ModelFace model={model} name={row.model} />
              <Button
                variant="ghost"
                size="sm"
                data-exception-edit={row.id}
                aria-label={m.settingsExceptionsEditLabel({ name: nameOf(row) })}
                onClick={() => setEditing(row.id)}
              >
                {m.settingsKnowledgeEdit()}
              </Button>
            </li>
          );
        })}
      </ul>
      {exceptions.length === 0 && editing !== "" && (
        <span className="fm-models-hint">{m.settingsExceptionsEmpty()}</span>
      )}
      {editing === "" && form(null)}
    </div>
  );
}

function ExceptionForm({
  row,
  models,
  onDone,
}: {
  row: Exception | null;
  models: readonly SlotModelView[];
  onDone: () => void;
}) {
  const [name, setName] = useState(row ? nameOf(row) : "");
  const [detail, setDetail] = useState(row && row.text !== row.title ? row.text : "");
  const saved = row ? findNamedOffering(row.model, models) : undefined;
  const [model, setModel] = useState(saved ? offeringKey(saved) : (row?.model ?? ""));
  const [scope, setScope] = useState(row?.scope ?? EVERY_PROJECT);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const collections = useKnowledgeRead<PanelKnowledgeCollections>("knowledge.collections", {});

  useEffect(() => {
    if (nameField.current) focusWithRing(nameField.current);
  }, []);

  const projects = [
    { value: EVERY_PROJECT, name: m.settingsExceptionsEveryProject() },
    ...(collections?.state === "ready" ? collections.collections : [])
      .filter((item) => !item.private)
      .map((item) => ({ value: item.scope, name: item.name })),
  ];
  if (!projects.some((option) => option.value === scope))
    projects.push({ value: scope, name: row?.scopeName ?? scope });

  const send = async (change: KnowledgeDirectionChange) => {
    setError(null);
    setSaving(true);
    try {
      await window.infinitary.knowledge.setDirection(change);
      onDone();
    } catch (caught) {
      setError(await refusalWords(change, caught));
      setSaving(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const title = name.trim().replace(/\s+/g, " ");
    if (!title) return setError(m.settingsExceptionsNeedName());
    if (!model) return setError(m.settingsExceptionsNeedModel());
    const reason = m.settingsKnowledgeNoteDefault();
    // A rule is its name alone until something says what counts.
    const text = detail.trim() || title;
    void send(
      row
        ? {
            op: "revise",
            id: row.id,
            title,
            text,
            scope,
            model,
            expectedRevision: row.revision,
            reason,
          }
        : { op: "add", title, text, scope, model, reason },
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    onDone();
  };

  return (
    <form className="fm-exc-form" data-exception-form="" onKeyDown={onKeyDown} onSubmit={submit}>
      <label>
        <span className="fm-models-hint">{m.settingsExceptionsKind()}</span>
        <input
          ref={nameField}
          value={name}
          maxLength={DIRECTION_TITLE_MAX}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label>
        <span className="fm-models-hint">{m.settingsExceptionsDetail()}</span>
        <textarea
          rows={3}
          maxLength={4000}
          value={detail}
          onChange={(event) => setDetail(event.target.value)}
        />
      </label>
      <label>
        <span className="fm-models-hint">{m.settingsExceptionsModel()}</span>
        <select value={model} onChange={(event) => setModel(event.target.value)}>
          <option value="">{m.settingsExceptionsChooseModel()}</option>
          {models.map((each) => (
            <option key={offeringKey(each)} value={offeringKey(each)}>
              {`${each.providerLabel} · ${chipDisplayParts(each).label}`}
            </option>
          ))}
          {model && !models.some((each) => offeringKey(each) === model) && (
            <option value={model}>{model}</option>
          )}
        </select>
      </label>
      <label>
        <span className="fm-models-hint">{m.settingsExceptionsProject()}</span>
        <select value={scope} onChange={(event) => setScope(event.target.value)}>
          {projects.map((option) => (
            <option key={option.value} value={option.value}>
              {option.name}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p role="alert" className="fm-exc-error">
          {error}
        </p>
      )}
      <div className="fm-exc-actions">
        <Button type="submit" variant="primary" size="sm" disabled={saving}>
          {m.settingsExceptionsSave()}
        </Button>
        <Button variant="ghost" size="sm" onClick={onDone}>
          {m.settingsKnowledgeCancel()}
        </Button>
        {row && !removing && (
          <Button
            className="fm-exc-remove"
            variant="ghost"
            size="sm"
            onClick={() => setRemoving(true)}
          >
            {m.settingsExceptionsRemove()}
          </Button>
        )}
      </div>
      {row && removing && (
        <div className="fm-exc-actions" data-exception-remove-ask="">
          <span className="fm-models-hint">{m.settingsExceptionsRemoveAsk()}</span>
          <Button
            variant="danger"
            size="sm"
            disabled={saving}
            onClick={() =>
              void send({
                op: "retire",
                id: row.id,
                expectedRevision: row.revision,
                reason: m.settingsKnowledgeNoteDefault(),
              })
            }
          >
            {m.settingsExceptionsRemove()}
          </Button>
          <Button variant="ghost" size="sm" autoFocus onClick={() => setRemoving(false)}>
            {m.settingsKnowledgeKeep()}
          </Button>
        </div>
      )}
    </form>
  );
}
