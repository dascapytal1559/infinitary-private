import type React from "react";
import { CallChip } from "../design/voice/CallControls";
import { useCardMaximized } from "./stage/cardMaximized";
import { useCallFace } from "./useCallFace";

/** The top bar's control after the chip, or the last one before it. */
export function besideChip(chip: HTMLElement): HTMLElement | undefined {
  const bar = chip.closest("[data-topbar]");
  const others = [...(bar?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])].filter(
    (button) => !chip.contains(button) && button.checkVisibility(),
  );
  const after = others.find(
    (button) => chip.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  return after ?? others.at(-1);
}

/** The call's chip in the top bar, while a maximized card covers the message box. */
export function CoveredCall({ style }: { style: React.CSSProperties }) {
  const call = useCallFace();
  const maximized = useCardMaximized();
  return call && maximized ? (
    <CallChip call={call} style={style} leavesFocusTo={besideChip} />
  ) : null;
}
