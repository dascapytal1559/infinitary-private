import * as m from "@shared/i18n/messages.generated";
import { Badge } from "../design";

/**
 * The Settings places this fork added or changed, by the place's id, and where
 * each is marked: on its own row, or once on the heading of a section whose rows
 * are all the fork's. A new or changed row joins this list (FORK.md); a row
 * that is upstream's own stays off it, and so does one whose only change is a
 * fix that leaves its look and choices as upstream has them.
 */
export const FORK_SETTINGS: Readonly<Record<string, "row" | "heading">> = {
  // Upstream's rows, changed here: a three-way choice for a switch, a follow-the-computer pick, a fork update part.
  notifications: "row",
  theme: "row",
  version: "row",
  // A project page's rows have no Settings place; these name them for the list.
  "project-icon": "row",
  "project-in-groups": "row",
  "move-repository": "row",
  "panel-spacing": "row",
  "phone-push-key": "row",
  "project-groups": "heading",
  "project-labels": "row",
  "program-updates": "row",
  "theme-follow": "row",
  // Settings → Secrets → Management, in place of upstream's sensor test on a Mac.
  "never-password": "row",
};

/** The sections only this fork has, each marked on its tab. */
export const FORK_SECTIONS: ReadonlySet<string> = new Set([
  "fork",
  "jobs-and-programs",
  "knowledge",
]);

/**
 * Runbooks, Automation, Programs, Knowledge and Features: the sections the fork
 * stands together at the bottom of the tab column, with room above the first
 * (FORK.md). The room is all that marks them: upstream's column has no heading.
 */
export const REGISTRY_SECTIONS: ReadonlySet<string> = new Set([
  "runbooks",
  "automation",
  "jobs-and-programs",
  "knowledge",
  "fork",
]);

/** The mark after the name of a fork-only setting. */
export function ForkBadge() {
  return (
    // Tighter than a Badge elsewhere, so it sits in a title's line without heightening it.
    <Badge
      tone="accent"
      style={{ marginInlineStart: "var(--space-2)", padding: "0 5px", lineHeight: 1.3 }}
    >
      {m.settingsForkBadge()}
    </Badge>
  );
}
