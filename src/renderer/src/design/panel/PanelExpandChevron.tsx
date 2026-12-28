import type { CSSProperties } from "react";

/**
 * The expand mark of anything that folds: a 14px thin chevron that points the
 * way a line reads while closed and down while open (panelExpandChevron.css).
 * It is in the panel library, so a panel's own groups reuse it rather than
 * drawing another glyph.
 */
// The turn is inline, not in a stylesheet: a phone draws a panel with the computer's copy of this component
// under its own app's stylesheet, which may be older.
function panelExpandChevronStyle(collapsed: boolean): CSSProperties {
  return {
    display: "inline-flex",
    flexShrink: 0,
    alignItems: "center",
    color: "var(--fg-2)",
    transform: collapsed ? "rotate(calc(-90deg * var(--inf-fold-turn, 1)))" : "none",
    transition: "transform var(--dur-fast) var(--ease-out)",
  };
}

export function PanelExpandChevron({ collapsed }: { collapsed: boolean }) {
  return (
    <span
      data-panel-expand-chevron=""
      data-closed={collapsed ? "" : undefined}
      aria-hidden="true"
      style={panelExpandChevronStyle(collapsed)}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </span>
  );
}
