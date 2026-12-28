import { ADVOCATE_COLORS, type AdvocateMark, advocateMarkWords } from "@shared/advocateGuess";
import type { CSSProperties } from "react";

/**
 * The advocate's mark on the footer button it guesses (docs/card-authoring.md, "The advocate's
 * mark"): over the button's top corner and out of its layout, so a late guess moves no button. The
 * percent shows once on a card, so a card whose body carries it draws the dot alone here.
 */
export function AdvocateButtonMark({
  mark,
  actionId,
  theme,
}: {
  mark: AdvocateMark | undefined;
  actionId: string;
  theme: "dark" | "light";
}) {
  if (mark?.action !== actionId) return null;
  const counted = mark.fields.length === 0;
  const words = advocateMarkWords(mark, counted);
  return (
    <span
      role="img"
      aria-label={words}
      title={words}
      data-advocate-mark={mark.notSure ? "not-sure" : "sure"}
      style={{
        position: "absolute",
        top: -10,
        insetInlineEnd: -8,
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        boxSizing: "border-box",
        height: 16,
        padding: counted ? "0 6px" : "0 3px",
        borderRadius: "var(--radius-pill)",
        background: "var(--bg-2)",
        border: "1px solid var(--line-2)",
        color: ADVOCATE_COLORS[theme],
        fontFamily: "var(--font-ui)",
        fontSize: "var(--text-xs)",
        fontWeight: 500,
        fontVariantNumeric: "tabular-nums",
        lineHeight: 1,
        whiteSpace: "nowrap",
      }}
    >
      <span
        style={{
          boxSizing: "border-box",
          width: 8,
          height: 8,
          border: "2px solid currentColor",
          borderRadius: "50%",
          background: mark.notSure ? "none" : "currentColor",
        }}
      />
      {counted && `${mark.percent}%`}
    </span>
  );
}

/** What a marked button needs for the mark to sit on its own corner; it moves nothing in the button. */
export function advocateCorner(mark: AdvocateMark | undefined, actionId: string): CSSProperties {
  return mark?.action === actionId ? { position: "relative" } : {};
}
