import * as m from "@shared/i18n/messages.generated";
import type { ProjectGroupsView, ProjectGroupView } from "@shared/projectGroups";
import type { ReactNode, RefObject } from "react";
import { Button } from "../design";
import { ForkBadge } from "./forkSettings";
import { LABEL_GAP, ROW_GAP, SECTION_GAP } from "./settingRows";

/**
 * The Groups box under the projects list (design skill
 * components/projects/ProjectGroups): one line per group, each opening the
 * group's own page, then Add group.
 */
export function ProjectGroupsBox({
  view,
  box,
  chevron,
  onOpen,
  onAdd,
}: {
  view: ProjectGroupsView;
  box: RefObject<HTMLDivElement | null>;
  chevron: ReactNode;
  onOpen: (id: string) => void;
  onAdd: () => void;
}) {
  return (
    <section data-setting="project-groups" style={{ marginTop: SECTION_GAP }}>
      <div
        style={{
          fontSize: "var(--text-xs)",
          fontWeight: 500,
          letterSpacing: "var(--tracking-label)",
          color: "var(--fg-3)",
          marginBottom: LABEL_GAP,
        }}
      >
        <span style={{ textTransform: "uppercase" }}>{m.settingsProjectsGroups()}</span>
        <ForkBadge />
      </div>
      <div style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)", marginBottom: ROW_GAP }}>
        {m.settingsProjectsGroupsIntro()}
      </div>
      <div
        ref={box}
        style={{
          background: "var(--bg-1)",
          border: "1px solid var(--line-1)",
          borderRadius: "var(--radius-m)",
          overflow: "hidden",
        }}
      >
        {view.groups.map((group) => (
          <GroupLine
            key={group.id}
            group={group}
            chevron={chevron}
            onOpen={() => onOpen(group.id)}
          />
        ))}
        <div style={{ padding: "var(--space-3) 18px" }}>
          <Button variant="secondary" size="sm" data-group-add="" onClick={onAdd}>
            {m.settingsProjectsGroupAdd()}
          </Button>
        </div>
      </div>
    </section>
  );
}

function GroupLine({
  group,
  chevron,
  onOpen,
}: {
  group: ProjectGroupView;
  chevron: ReactNode;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      data-group-line={group.id}
      onClick={onOpen}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        width: "100%",
        padding: "12px 18px",
        background: "transparent",
        border: "none",
        borderBottom: "1px solid var(--line-1)",
        cursor: "pointer",
        textAlign: "start",
        color: "inherit",
        font: "inherit",
      }}
    >
      <span style={{ display: "flex", alignItems: "baseline", gap: 12, minWidth: 0 }}>
        {/* The size of a project's icon, so the names of both boxes line up. */}
        <span style={{ alignSelf: "center", display: "flex", color: "var(--fg-3)" }}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            aria-hidden="true"
          >
            <circle cx="9" cy="9" r="7.5" />
          </svg>
        </span>
        <span
          style={{ fontSize: "var(--text-sm)", color: "var(--fg-1)", overflowWrap: "anywhere" }}
        >
          {group.name}
        </span>
        <span
          data-group-words=""
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: "var(--text-xs)",
            color: "var(--fg-3)",
            whiteSpace: "nowrap",
          }}
        >
          {groupWords(group)}
        </span>
      </span>
      <span style={{ display: "inline-flex", color: "var(--fg-3)", flexShrink: 0 }}>{chevron}</span>
    </button>
  );
}

/** How much a group holds: its projects, then its rules when it has any. */
export function groupWords(group: ProjectGroupView): string {
  return [
    m.settingsProjectsCount({ count: group.members.length }),
    ...(group.rules.length ? [m.settingsProjectsGroupRules({ count: group.rules.length })] : []),
  ].join(" · ");
}
