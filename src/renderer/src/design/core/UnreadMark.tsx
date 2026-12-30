import type { UnreadKind } from "@shared/cards";
import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type React from "react";

/** How many unread cards are new and how many are updates of a card already seen. */
export type UnreadCounts = Record<UnreadKind, number>;

/** The counts in the order they are drawn and said, new first, with no zero among them. */
export const unreadTally = (counts: UnreadCounts): { kind: UnreadKind; count: number }[] =>
  (["new", "updated"] as const).flatMap((kind) =>
    counts[kind] > 0 ? [{ kind, count: counts[kind] }] : [],
  );

/** The count in words, for a tooltip and assistive technology: "1 new, 1 updated". */
export function unreadWords(counts: UnreadCounts): string {
  const [first, second] = unreadTally(counts).map(({ kind, count }) =>
    kind === "new" ? m.uiCardStackNew({ count }) : m.uiCardStackUpdated({ count }),
  );
  return second
    ? m.uiCardStackNewAndUpdated({ fresh: first ?? "", updated: second })
    : (first ?? "");
}

// The half circle is taller than the dot so that the two weigh the same. Its
// corners are physical: the flat side is its left in every language.
const SHAPES: Record<UnreadKind, { width: number; height: number; borderRadius: string }> = {
  new: { width: 6, height: 6, borderRadius: "50%" },
  updated: { width: 4, height: 8, borderRadius: "0 4px 4px 0" },
};

export type UnreadMarkProps = {
  kind: UnreadKind;
  /** The mark stands in a line of words: centered on their capitals. */
  inText?: boolean;
  style?: React.CSSProperties;
};

/** An unread card's mark (design skill CardStack): a full circle for new, a half circle for updated. */
export function UnreadMark({ kind, inText = false, style }: UnreadMarkProps) {
  const shape = SHAPES[kind];
  return (
    <span
      aria-hidden="true"
      data-unread-mark={kind}
      style={{
        display: "inline-block",
        flexShrink: 0,
        ...shape,
        background: "var(--accent)",
        ...(inText ? { verticalAlign: `calc(0.35em - ${shape.height / 2}px)` } : {}),
        ...style,
      }}
    />
  );
}

/** Each mark with its number; whatever holds it carries `unreadWords` as its name. */
export function UnreadCount({ counts }: { counts: UnreadCounts }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "var(--space-2)",
        // A label's tracking would add its space after each number, off the chip's center.
        letterSpacing: 0,
      }}
    >
      {unreadTally(counts).map(({ kind, count }) => (
        <span
          key={kind}
          data-unread-count={kind}
          style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-1)" }}
        >
          <UnreadMark kind={kind} />
          {formatNumber(count)}
        </span>
      ))}
    </span>
  );
}
