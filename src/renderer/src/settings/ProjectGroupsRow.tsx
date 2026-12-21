import * as m from "@shared/i18n/messages.generated";
import type { ProjectGroupsView } from "@shared/projectGroups";
import { Button } from "../design";
import { ForkBadge } from "./forkSettings";

/** The groups a project is in, on its page, each opening the group's own page. */
export function ProjectGroupsRow({
  view,
  projectId,
  onOpen,
}: {
  view: ProjectGroupsView;
  projectId: string;
  onOpen: (id: string) => void;
}) {
  const groups = view.groups.filter((group) =>
    group.members.some((member) => member.id === projectId),
  );
  return (
    <div
      data-project-groups-row=""
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        flexWrap: "wrap",
        padding: "10px 0",
        borderTop: "1px solid var(--line-1)",
      }}
    >
      <div style={{ minWidth: 220, flex: "1 1 0" }}>
        <div style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--fg-1)" }}>
          {m.settingsProjectsGroups()}
          <ForkBadge />
        </div>
        <div style={{ fontSize: "var(--text-xs)", color: "var(--fg-3)" }}>
          {groups.length ? m.settingsProjectsGroupsReads() : m.settingsProjectsGroupsNone()}
        </div>
      </div>
      <span style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)" }}>
        {groups.map((group) => (
          <Button
            key={group.id}
            variant="secondary"
            size="sm"
            data-project-in-group={group.id}
            aria-label={m.settingsProjectsGroupOpen({ group: group.name })}
            onClick={() => onOpen(group.id)}
          >
            {group.name}
          </Button>
        ))}
      </span>
    </div>
  );
}
