import type { CardAsked } from "@shared/cards";
import { useState } from "react";
import { askedInBubble, askedLabel, askedText } from "./askedWords";
import { CARD_SIZES } from "./cardGeometry";
import { QuestionBubble } from "./QuestionBubble";

/**
 * The body's own column: its 66-character line and its two insets
 * (`CARD_MEASURE_STYLE`, the body document's padding), in the body's type.
 */
const TEXT_COLUMN = "calc(66ch + 2 * var(--space-1))";
/** A maximized preview's column is its body's: a Full card's width (`CARD_MAXIMIZED_STYLE`). */
const PREVIEW_COLUMN = `${CARD_SIZES.full}px`;
/**
 * Centres the column where the body centres its own. The row also keeps clear
 * of a box beside the title (`--asked-aside`), which the body does not, so half
 * of that room is given back while the column still fits beside the box.
 */
const centred = (column: string) =>
  `clamp(0px, calc((100% + var(--asked-aside, 0px) - ${column}) / 2), calc(100% - ${column}))`;

/** The least room a name takes beside the label before it moves under it. */
const WORDS_BESIDE = 240;
const WORDS_ROOM = { flex: `1 1 ${WORDS_BESIDE}px`, minWidth: 0 } as const;

/**
 * The line under a card's title saying where its work came from, with its
 * own label and time (INF-1610, INF-1963, INF-2326): the captain's words in
 * the grey bubble, or an automation's name or a task's title without it.
 * The line keeps the body's text column, and stays in the card's head, above
 * the body's scroll. When the line names a source card (`replied` or `chose` with `cardId`),
 * the label opens that card on click or keyboard activation.
 */
export function AskedLine({
  asked,
  onOpenCard,
  maximized,
}: {
  asked: CardAsked;
  onOpenCard?: (cardId: string) => void;
  /** How a maximized card's body is laid out; absent while the card is not maximized. */
  maximized?: "reading" | "preview" | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [hot, setHot] = useState(false);
  const text = askedText(asked);
  const label = askedLabel(asked);
  const openCardId = asked.cardId && onOpenCard ? asked.cardId : undefined;
  const column = maximized === "preview" ? PREVIEW_COLUMN : TEXT_COLUMN;
  return (
    <div
      data-card-asked={asked.kind ?? "asked"}
      // Short words share the label's row (#627); a name moves under it only
      // when less than WORDS_BESIDE is left beside it.
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "baseline",
        columnGap: "var(--space-2)",
        rowGap: "var(--space-1)",
        boxSizing: "border-box",
        // `ch` in the column is the body text's.
        fontFamily: "var(--font-ui)",
        fontSize: "var(--text-base)",
        maxWidth: column,
        paddingInline: "var(--space-1)",
        marginInlineStart: maximized ? centred(column) : undefined,
      }}
    >
      {openCardId ? (
        <button
          type="button"
          data-card-asked-label=""
          data-card-asked-open={openCardId}
          onClick={() => onOpenCard?.(openCardId)}
          onPointerEnter={() => setHot(true)}
          onPointerLeave={() => setHot(false)}
          onFocus={(event) => {
            if (event.currentTarget.matches(":focus-visible")) setHot(true);
          }}
          onBlur={() => setHot(false)}
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: "var(--text-xs)",
            lineHeight: "var(--leading-body)",
            color: hot ? "var(--accent)" : "var(--fg-3)",
            textDecoration: "underline",
            textDecorationThickness: 1,
            textUnderlineOffset: 2,
            background: "transparent",
            border: "none",
            padding: 0,
            textAlign: "start",
            alignSelf: "flex-start",
            cursor: "pointer",
            borderRadius: "var(--radius-s)",
          }}
        >
          {label}
        </button>
      ) : (
        <span
          data-card-asked-label=""
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: "var(--text-xs)",
            lineHeight: "var(--leading-body)",
            color: "var(--fg-3)",
          }}
        >
          {label}
        </span>
      )}
      {askedInBubble(asked) ? (
        // Sized by its words: one that does not fit beside the label on one line
        // takes a row of its own, where it can reach both edges of the text.
        <span style={{ display: "flex", flex: "0 1 auto", minWidth: 0 }}>
          <QuestionBubble text={text} open={open} onOpenChange={setOpen} />
        </span>
      ) : text.trim() ? (
        <span
          data-card-asked-name=""
          style={{
            ...WORDS_ROOM,
            fontSize: "var(--text-sm)",
            lineHeight: "var(--leading-body)",
            color: "var(--fg-2)",
          }}
        >
          {text}
        </span>
      ) : null}
    </div>
  );
}
