import type { PanelKnowledgeDirectionRow } from "@infinitary/contracts";
import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { DIRECTION_TITLE_MAX } from "@shared/knowledge";
import { findNamedOffering, offeringKey, type SlotModelView } from "@shared/modelSlots";
import { cutText } from "@shared/textCut";
import { useState } from "react";
import { refusalWords } from "./KnowledgeDirectionEditor";
import { useAllDirections } from "./knowledgeReads";
import { chipDisplayParts } from "./levelDrops";
import "./exceptions.css";

/**
 * The Models board's Exceptions lane (docs/knowledge.md, "Exceptions"): each
 * standing direction that names a model, with that model to change. Adding,
 * wording and removing a rule are asked of the first mate, so the page stays
 * a list. The app does not match work to these; the first mate names the
 * rule's model.
 */

/** A direction without a project: the first mate alone reads it, in every project. */
const EVERY_PROJECT = "captain";

export type Exception = PanelKnowledgeDirectionRow & { model: string };

/** Every current direction that names a model, or null while Knowledge gives none. */
export function useExceptions(): Exception[] | null {
  const read = useAllDirections("all", "");
  if (read?.state !== "ready") return null;
  return read.rows.filter((row): row is Exception => Boolean(row.model));
}

/** A rule's name as the lane shows it: its title, or its first words on one line. */
function nameOf(row: Exception): string {
  if (row.title) return row.title;
  const line = row.text.replace(/\s+/g, " ");
  return line.length > DIRECTION_TITLE_MAX ? `${cutText(line, DIRECTION_TITLE_MAX - 1)}…` : line;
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
  const all = [...models, ...byName];
  return (
    <div className="fm-models-lane" data-slot-group="exceptions">
      <div className="fm-models-lane-head">
        <span className="fm-models-label">{m.settingsExceptionsHeading()}</span>
        <span className="fm-models-hint">{m.settingsExceptionsHint()}</span>
      </div>
      <ul className="fm-exc-rows">
        {exceptions.map((row) => (
          <ExceptionRow key={row.id} row={row} models={all} />
        ))}
      </ul>
      {exceptions.length === 0 && (
        <span className="fm-models-hint">{m.settingsExceptionsEmpty()}</span>
      )}
    </div>
  );
}

function noteFor(model: SlotModelView | undefined): string | null {
  if (!model) return m.settingsExceptionsNotServed();
  const out = model.spent;
  if (out)
    return out.resetsAt === undefined
      ? m.settingsExceptionsSpentUnknown()
      : m.settingsExceptionsSpent({
          time: formatDateTime(out.resetsAt, { dateStyle: "medium", timeStyle: "short" }),
        });
  return model.slots.length === 0 ? m.settingsExceptionsNoLevel() : null;
}

function ExceptionRow({ row, models }: { row: Exception; models: readonly SlotModelView[] }) {
  const [error, setError] = useState<string | null>(null);
  const model = findNamedOffering(row.model, models);
  const note = noteFor(model);
  const value = model ? offeringKey(model) : row.model;

  const choose = async (next: string) => {
    setError(null);
    const change = {
      op: "revise",
      id: row.id,
      text: row.text,
      scope: row.scope,
      model: next,
      expectedRevision: row.revision,
      reason: m.settingsKnowledgeNoteDefault(),
    } as const;
    try {
      await window.infinitary.knowledge.setDirection(change);
    } catch (caught) {
      setError(await refusalWords(change, caught));
    }
  };

  return (
    <li className="fm-exc-row" data-exception={row.id}>
      <span className="fm-exc-what">
        <span className="fm-exc-name">{nameOf(row)}</span>
        {row.scope !== EVERY_PROJECT && <span className="fm-models-hint">{row.scopeName}</span>}
        {note && <span className="fm-exc-note">{note}</span>}
        {error && (
          <span role="alert" className="fm-exc-error">
            {error}
          </span>
        )}
      </span>
      <select
        className="fm-exc-model"
        aria-label={m.settingsExceptionsModelFor({ name: nameOf(row) })}
        value={value}
        onChange={(event) => void choose(event.target.value)}
      >
        {models.map((each) => (
          <option key={offeringKey(each)} value={offeringKey(each)}>
            {`${each.providerLabel} · ${chipDisplayParts(each).label}`}
          </option>
        ))}
        {!model && <option value={row.model}>{row.model}</option>}
      </select>
    </li>
  );
}
