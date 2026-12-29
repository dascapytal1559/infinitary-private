import type { ReactNode } from "react";
import "./chipSegment.css";

/** One part of a chip, a native select or a word (design skill, components/core/ChipSegment.prompt.md). */
export function ChipSegment({ children }: { children: ReactNode }) {
  return <span className="fm-chip-segment">{children}</span>;
}
