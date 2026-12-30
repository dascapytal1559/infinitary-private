import * as m from "@shared/i18n/messages.generated";
import { offeringKey, type ReasoningPick, type Slot, type SlotModelView } from "@shared/modelSlots";
import { reasoningWord } from "@shared/reasoning";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../design";
import { ChipSegment } from "../design/core/ChipSegment";
import { focusWithRing } from "../design/focus";
import { REASONING_WORDS, reasoningLabel } from "./reasoningWords";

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
  const save = async (value: ReasoningPick | null) => {
    if (saving) return;
    restoreFocus.current = root.current?.contains(document.activeElement) ?? false;
    setSaving(true);
    setError(false);
    try {
      setError(!(await onSave?.(offeringKey(model), slot, value)));
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };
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
      {error && (
        <span role="alert" className="fm-models-hint">
          {m.settingsReasoningSaveFailed()}
        </span>
      )}
    </span>
  );
}

function pickWord(pick: ReasoningPick): string {
  return pick === "persistent"
    ? reasoningWord({ level: "max", persistent: true })
    : reasoningWord({ level: pick });
}
