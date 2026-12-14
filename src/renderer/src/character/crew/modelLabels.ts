import type { CrewmateFrame } from "./orbit";
import { CREW_NAMES_UP_TO } from "./orbitalPlanes";

/** The captain's reviewed label treatment, in actual screen pixels: the width holds either line. */
export const CREW_MODEL_LABEL = { maxWidthPx: 160, gapPx: 4, edgePx: 8 };

/** One crewmate's label: its work's short title over its model, or either line alone. */
export type CrewLabel = { title?: string; model?: string };

// i18n-exempt: the model family as its maker writes it
const MAKER_PREFIX = "Claude ";

/**
 * A model's name where space is short: the maker's word goes and the model and
 * its version stay. Settings, records and summaries keep the full name.
 */
export function shortModelName(name: string): string {
  return name.startsWith(MAKER_PREFIX) ? name.slice(MAKER_PREFIX.length).trim() || name : name;
}

/** The label's lines as its button says them, or empty when it shows none. */
export function crewLabelText(label: CrewLabel | undefined): string {
  return [label?.title, label?.model].filter(Boolean).join(", ");
}

/** Active painted orbits and the crew on them. Departing crew do not count;
 * historical ring-mode frames all share the same orbit.
 */
export function crewModelLabelsVisible(
  crew: readonly Pick<CrewmateFrame, "plane" | "phase" | "computerId">[],
): boolean {
  const active = crew.filter((frame) => frame.phase !== "leaving");
  return (
    active.length <= CREW_NAMES_UP_TO &&
    new Set(
      active.map((frame) =>
        frame.computerId ? `${frame.computerId}:${frame.plane ?? 0}` : (frame.plane ?? 0),
      ),
    ).size === 1
  );
}

/** Fits labels inside the existing canvas without shifting their character.
 * The crowded formation scales the character, not the label's text.
 */
export function crewModelLabelPlacement(
  frame: Pick<CrewmateFrame, "x" | "y" | "size">,
  extent: number,
  scale: number,
  /** Half the crew canvas's width, px: the formation's square, or the window-wide scene's. */
  halfWidth: number = extent / 2,
) {
  return {
    x: extent / 2 + frame.x,
    y: extent / 2 + frame.y - frame.size * 0.4,
    width: Math.min(
      CREW_MODEL_LABEL.maxWidthPx,
      Math.max(1, (halfWidth - Math.abs(frame.x)) * 2 * scale - CREW_MODEL_LABEL.edgePx * 2),
    ),
  };
}
