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
import { type ReactNode, useId, useState } from "react";
import { Button } from "../design";
import { ChipSegment } from "../design/core/ChipSegment";
import { ForkBadge } from "./forkSettings";
import { REASONING_WORDS, reasoningLabel } from "./reasoningWords";

function useReasoningSave<T>(onSave: (value: T | null) => Promise<boolean> | undefined) {
  const [saves, setSaves] = useState(0);
  const [error, setError] = useState(false);
  const save = async (value: T | null) => {
    setError(false);
    setSaves((count) => count + 1);
    const made = await onSave(value);
    setSaves((count) => count - 1);
    setError(!made);
  };
  const failure = error && (
    <span role="alert" className="fm-models-hint">
      {m.settingsReasoningSaveFailed()}
    </span>
  );
  return { saving: saves > 0, save, failure };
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
  const { saving, save, failure } = useReasoningSave<ReasoningChoice>((value) =>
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
    <span className="fm-models-reasoning fm-models-level-reasoning">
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

/** What one offering is set to in one level, and what it can be set to there. */
function reasoningPicks(model: SlotModelView, slot: Slot) {
  const capabilities = model.reasoningCapabilities;
  const saved = model.reasoning?.[slot];
  const chosen: ReasoningPick | undefined =
    saved?.persistent && saved.chosen === "max" ? "persistent" : saved?.chosen;
  // Persistent follows Max, only where an account's own list offers it (docs/model-lists.md).
  const offered: ReasoningPick[] = [
    ...(capabilities?.levels ?? []),
    ...(capabilities?.persistent ? (["persistent"] as const) : []),
  ];
  return { chosen, offered };
}

/**
 * The reasoning a model's chip holds in one level, or null where its choices are unknown.
 * The chip under the pointer in a drag draws it too, inert and so with no `onPick`.
 */
export function reasoningSegment(
  model: SlotModelView,
  slot: Slot,
  { saving, onPick }: { saving?: boolean; onPick?: (value: ReasoningPick | null) => void } = {},
): ReactNode {
  const { chosen, offered } = reasoningPicks(model, slot);
  const fixed = model.reasoningCapabilities?.fixed;
  const unavailable = chosen && !offered.includes(chosen);
  return offered.length > 0 ? (
    <ChipSegment>
      <select
        aria-label={reasoningLabel(model, slot)}
        value={chosen ?? ""}
        aria-busy={saving}
        onChange={(event) => onPick?.((event.currentTarget.value as ReasoningPick | "") || null)}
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
  ) : fixed ? (
    <ChipSegment>
      <span>{reasoningWord({ level: fixed })}</span>
    </ChipSegment>
  ) : null;
}

/**
 * One control reaches only this offering in this level.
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
  const { saving, save, failure } = useReasoningSave<ReasoningPick>((value) =>
    onSave?.(offeringKey(model), slot, value),
  );
  const { chosen, offered } = reasoningPicks(model, slot);
  const segment = reasoningSegment(model, slot, { saving, onPick: (value) => void save(value) });
  return (
    <span className="fm-models-reasoning-row">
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
