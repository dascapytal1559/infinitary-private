import * as m from "@shared/i18n/messages.generated";
import { levelWord } from "@shared/levelWords";
import {
  offeringKey,
  type ReasoningChoice,
  type ReasoningPick,
  reasoningChoiceSchema,
  type Slot,
  type SlotModelView,
} from "@shared/modelSlots";
import { reasoningWord } from "@shared/reasoning";
import { levelDefaultReasoning } from "@shared/routingPolicy";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "../design";
import { ChipSegment } from "../design/core/ChipSegment";
import { focusWithRing } from "../design/focus";
import { ForkBadge } from "./forkSettings";
import { REASONING_WORDS, reasoningLabel } from "./reasoningWords";

function useReasoningSave<T>(onSave: (value: T | null) => Promise<boolean> | undefined) {
  const [saving, setSaving] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const restoreFocus = useRef(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!saving && restoreFocus.current) {
      restoreFocus.current = false;
      if (
        document.activeElement === document.body ||
        root.current?.contains(document.activeElement)
      ) {
        const target =
          root.current?.querySelector<HTMLElement>("select") ??
          root.current?.querySelector<HTMLElement>(":scope > button") ??
          root.current?.querySelector<HTMLElement>(".fm-models-chip-name");
        if (target) focusWithRing(target);
      }
    }
  }, [saving]);
  const save = async (value: T | null) => {
    if (saving) return;
    restoreFocus.current = root.current?.contains(document.activeElement) ?? false;
    setSaving(true);
    setError(false);
    try {
      setError(!(await onSave(value)));
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };
  const failure = error && (
    <span role="alert" className="fm-models-hint">
      {m.settingsReasoningSaveFailed()}
    </span>
  );
  return { root, saving, save, failure };
}

export type SaveLevelReasoning = (slot: Slot, value: ReasoningChoice | null) => Promise<boolean>;

export function LevelReasoningControl({
  slot,
  level,
  onSave,
}: {
  slot: Slot;
  level?: ReasoningChoice;
  onSave?: SaveLevelReasoning;
}) {
  const { root, saving, save, failure } = useReasoningSave<ReasoningChoice>((value) =>
    onSave?.(slot, value),
  );
  const id = useId();
  const builtIn = reasoningWord({ level: levelDefaultReasoning(slot) });
  if (!level || !onSave)
    return (
      <>
        <br />
        {m.settingsLevelsDefaultReasoning({ reasoning: builtIn })}
      </>
    );
  return (
    <span ref={root} className="fm-models-reasoning fm-models-level-reasoning">
      <label htmlFor={id}>{m.settingsLevelsReasoning()}</label>
      <span className="fm-models-default-pick">
        <select
          id={id}
          aria-label={`${levelWord(slot)}: ${m.settingsLevelsReasoning()}`}
          value={level}
          aria-busy={saving}
          onChange={(event) =>
            void save((event.currentTarget.value as ReasoningChoice | "") || null)
          }
        >
          {reasoningChoiceSchema.options.map((choice) => (
            <option key={choice} value={choice}>
              {pickWord(choice)}
            </option>
          ))}
          <option value="">{m.settingsLevelsRestoreReasoning({ reasoning: builtIn })}</option>
        </select>
        <ForkBadge />
      </span>
      {failure}
    </span>
  );
}

/**
 * One control reaches only this offering in this level. Saved state is never optimistic.
 * `chip` draws the model's chip around the choice; what a chip has no room for, such as
 * a refused save's words, follows it in the row.
 */
export function ReasoningControl({
  model,
  slot,
  chip = (segment) => segment,
  onSave,
}: {
  model: SlotModelView;
  slot: Slot;
  chip?: (segment: ReactNode) => ReactNode;
  onSave?: (key: string, slot: Slot, value: ReasoningPick | null) => Promise<boolean>;
}) {
  const { root, saving, save, failure } = useReasoningSave<ReasoningPick>((value) =>
    onSave?.(offeringKey(model), slot, value),
  );
  const capabilities = model.reasoningCapabilities;
  const saved = model.reasoning?.[slot];
  const chosen: ReasoningPick | undefined =
    saved?.persistent && saved.chosen === "max" ? "persistent" : saved?.chosen;
  // Persistent follows Max, only where an account's own list offers it (docs/model-lists.md).
  const offered: ReasoningPick[] = [
    ...(capabilities?.levels ?? []),
    ...(capabilities?.persistent ? (["persistent"] as const) : []),
  ];
  const unavailable = chosen && !offered.includes(chosen);
  const segment =
    offered.length > 0 ? (
      <ChipSegment>
        <select
          aria-label={reasoningLabel(model, slot)}
          value={chosen ?? ""}
          aria-busy={saving}
          onChange={(event) => void save((event.currentTarget.value as ReasoningPick | "") || null)}
        >
          <option value="">{REASONING_WORDS.useLevelDefault}</option>
          {unavailable && (
            <option value={chosen} disabled>
              {m.settingsReasoningSavedUnavailable({ reasoning: pickWord(chosen) })}
            </option>
          )}
          {offered.map((level) => (
            <option key={level} value={level}>
              {pickWord(level)}
            </option>
          ))}
        </select>
      </ChipSegment>
    ) : capabilities?.fixed ? (
      <ChipSegment>
        <span>{reasoningWord({ level: capabilities.fixed })}</span>
      </ChipSegment>
    ) : null;
  return (
    <span ref={root} className="fm-models-reasoning-row">
      {chip(segment)}
      {!segment && <span className="fm-models-hint">{m.settingsReasoningUnavailable()}</span>}
      {chosen && offered.length === 0 && (
        <Button variant="ghost" size="sm" onClick={() => void save(null)}>
          {REASONING_WORDS.useLevelDefault}
        </Button>
      )}
      {failure}
    </span>
  );
}

function pickWord(pick: ReasoningPick): string {
  return pick === "persistent"
    ? reasoningWord({ level: "max", persistent: true })
    : reasoningWord({ level: pick });
}
