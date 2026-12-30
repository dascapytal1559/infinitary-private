import * as m from "@shared/i18n/messages.generated";
import { useRef } from "react";
import { IconButton } from "../design";
import { fixedKeys } from "../design/core/fixedKeys";
import { useLeavesFocusTo } from "../design/focus";
import { Glyph } from "../design/voice/CallControls";
import { pressInterrupt } from "./interrupt";
import "./interruptControl.css";

const messageField = () => document.querySelector<HTMLElement>("[data-voice-input-field]");

/**
 * Ends the first mate's turn from its own line (docs/composer.md,
 * "Interrupting your first mate"). Its press is its own, never the round's,
 * so it opens no conversation. A turn that ends while it holds the focus
 * leaves the keyboard in the message box.
 */
export function InterruptControl() {
  const ref = useRef<HTMLButtonElement>(null);
  useLeavesFocusTo(ref, messageField);
  return (
    <IconButton
      ref={ref}
      label={m.commandFirstmateInterrupt()}
      {...fixedKeys("Interrupt" /* i18n-exempt: key name */)}
      size={20}
      className="interrupt-control"
      // interruptControl.css shows it on rest or focus and sets its color.
      style={{ opacity: undefined, color: undefined, transition: undefined }}
      data-interrupt-firstmate=""
      onClick={(event) => {
        event.stopPropagation();
        pressInterrupt();
      }}
    >
      <Glyph d="M18 6 6 18M6 6l12 12" />
    </IconButton>
  );
}
