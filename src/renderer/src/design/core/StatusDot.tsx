import type React from "react";
import { useRestLabel } from "./restLabel";

export type StatusDotTone = "ok" | "ring" | "warn" | "danger" | "idle" | "busy" | "captain";

export type StatusDotProps = {
  /**
   * ok = signed in with a reading · ring = signed in, nothing read yet ·
   * warn = a stale last-known-good · danger = sign in again · idle = paused ·
   * busy = work in flight on this row (ember, the working crewmate's heat) ·
   * captain = the captain's own hold on this row (violet: a task's browser
   * while he has control of it).
   */
  tone?: StatusDotTone;
  /** Accessible name, and the tooltip unless the caller already shows the same words. */
  label: string;
  /** False only where an audited caller already shows this exact state. */
  nativeTitle?: boolean;
  /**
   * The dot is a Tab stop of its own, and its words show in the label the
   * app draws on rest, the pointer's or the keyboard's focus, instead of the
   * native title: for a row whose state the dot alone says (docs/keyboard.md,
   * "Facts shown on rest"). Never inside a control, which names it already.
   */
  focusable?: boolean;
  style?: React.CSSProperties;
};

const disc = (color: string) => <circle cx="8" cy="8" r="6.6" fill={color} />;

const hollow = <circle cx="8" cy="8" r="5.3" fill="none" stroke="var(--fg-3)" strokeWidth="2.6" />;

/**
 * Each tone's shape in a 16-unit box, so no dot rests on its color alone:
 * --warn and --hot are one ember, and only the shape tells them apart. Under
 * 10px a ring, a disc and a diamond are the only shapes that stay distinct;
 * a finer mark blurs. The danger diamond's points pass the box's edge, so it
 * reads as large as the disc.
 */
const shapes: Record<StatusDotTone, React.ReactNode> = {
  ok: disc("var(--ok)"),
  captain: disc("var(--captain)"),
  busy: disc("var(--hot)"),
  idle: hollow,
  ring: hollow,
  warn: <path d="M8 1.9 14.1 8 8 14.1 1.9 8z" fill="none" stroke="var(--warn)" strokeWidth="2.6" />,
  danger: <path d="M8 -.8 16.8 8 8 16.8-.8 8z" fill="var(--danger)" />,
};

/**
 * One 6px dot per list row in place of a status Badge (design skill
 * StatusDot): the calm way to say "signed in" eleven times on one screen.
 */
export function StatusDot({
  tone = "ring",
  label,
  nativeTitle = true,
  focusable = false,
  style,
}: StatusDotProps) {
  const rest = useRestLabel(focusable && nativeTitle ? label : undefined, { fact: true });
  return (
    <span
      role="img"
      aria-label={label}
      title={nativeTitle && !focusable ? label : undefined}
      tabIndex={focusable && nativeTitle ? 0 : undefined}
      {...(focusable ? rest : {})}
      data-tone={tone}
      style={{
        display: "inline-block",
        width: 6,
        height: 6,
        flexShrink: 0,
        ...style,
      }}
    >
      <svg
        viewBox="0 0 16 16"
        width={6}
        height={6}
        aria-hidden="true"
        style={{ display: "block", overflow: "visible" }}
      >
        {shapes[tone]}
      </svg>
    </span>
  );
}
