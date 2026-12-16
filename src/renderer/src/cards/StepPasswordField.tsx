import * as m from "@shared/i18n/messages.generated";
import type { PasswordStepPress } from "@shared/terminalStep";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { SecretField, type SecretFieldHandle } from "../design";

/**
 * The masked password field of an administrator step (docs/required-actions.md,
 * "Run with password"): host chrome between the step card's body and its
 * buttons, drawn for the card whose button holds the press
 * (`stepPasswordPress`). The password stays in this input alone, never in a
 * store, a card answer or the body's frame, until Run with password reads it
 * (`takeStepPassword`), which empties the field. Tab reaches it; Enter runs.
 */
export function StepPasswordField({
  cardId,
  press,
  disabled,
  onRun,
}: {
  cardId: string;
  /** The offer this field was drawn for: what is typed here goes with no other. */
  press: PasswordStepPress;
  disabled?: boolean;
  onRun: () => void;
}) {
  const input = useRef<SecretFieldHandle>(null);
  const { computers } = press;
  const [picked, setPicked] = useState(computers[0]?.id ?? "");
  const computer = computers.find((entry) => entry.id === picked) ?? computers[0];
  const computerId = computer?.id ?? "";
  useEffect(() => {
    const reader = () => {
      const typed = input.current?.value ?? "";
      // A pasted password may end in a line break, which sudo would read as its end anyway.
      const password = typed.replace(/[\r\n]+$/, "");
      if (!password) {
        input.current?.focus();
        return undefined;
      }
      if (input.current) input.current.value = "";
      return { press, computer: computerId, password };
    };
    readers.set(cardId, reader);
    return () => {
      if (readers.get(cardId) === reader) readers.delete(cardId);
    };
  }, [cardId, press, computerId]);
  useEffect(
    () => () => {
      if (input.current) input.current.value = "";
    },
    [],
  );
  const id = `step-password-${cardId}`;
  return (
    <div
      data-step-password={cardId}
      style={{
        minWidth: 0,
        // The body's measure and left edge, as the secret ask's fields.
        maxWidth: "44rem",
        marginInlineStart: "var(--space-2)",
        padding: "var(--space-1) 0 0",
      }}
    >
      {computers.length > 1 ? (
        <select
          aria-label={m.cardRequiredActionPasswordComputer()}
          value={computerId}
          disabled={disabled}
          onChange={(event) => {
            // One computer's password never goes to another.
            if (input.current) input.current.value = "";
            setPicked(event.target.value);
          }}
          style={SELECT}
        >
          {computers.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      ) : null}
      <label
        htmlFor={id}
        style={{
          display: "block",
          marginBottom: 6,
          fontSize: "var(--text-sm)",
          fontWeight: 500,
          color: "var(--fg-1)",
          overflowWrap: "anywhere",
        }}
      >
        {m.cardRequiredActionPasswordField({ computer: computer?.name ?? "" })}
      </label>
      <SecretField
        id={id}
        handle={input}
        disabled={disabled}
        onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onRun();
        }}
      />
      <p style={{ margin: "6px 0 0", fontSize: "var(--text-xs)", color: "var(--fg-3)" }}>
        {m.cardRequiredActionPasswordNote({ computer: computer?.name ?? "" })}
      </p>
    </div>
  );
}

const SELECT: React.CSSProperties = {
  marginBottom: "var(--space-2)",
  padding: "var(--space-1) var(--space-3)",
  font: "inherit",
  fontSize: "var(--text-sm)",
  color: "var(--fg-1)",
  background: "var(--bg-1)",
  border: "1px solid var(--line-2)",
  borderRadius: "var(--radius-sm)",
};

/** The drawn fields, by card id: only Run with password reads them. */
const readers = new Map<string, () => TypedStepPassword | undefined>();

type TypedStepPassword = { press: PasswordStepPress; computer: string; password: string };

/**
 * The password typed on a card, the offer its field was drawn for and the
 * computer it is for, read once: the field empties. Undefined, with the field focused, when nothing is typed.
 */
export function takeStepPassword(cardId: string): TypedStepPassword | undefined {
  return readers.get(cardId)?.();
}
