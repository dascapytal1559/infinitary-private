import type { ProjectGroupsView } from "@shared/projectGroups";
import { useEffect, useState } from "react";
import { useBoardProjects } from "../character/crew/useCrewBoard";

/**
 * Every project group, read again when a group, a rule kept for one or a
 * project changes; null until they are read, and on a first mate's computer
 * too old to keep any.
 */
export function useProjectGroups(): ProjectGroupsView | null {
  const [view, setView] = useState<ProjectGroupsView | null>(null);
  const projects = useBoardProjects()
    .map((project) => `${project.id} ${project.name}`)
    .join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: a project added, renamed or removed is read again
  useEffect(() => {
    let live = true;
    const read = () =>
      window.infinitary.projects.groups().then(
        (next) => {
          if (live) setView(next);
        },
        () => undefined,
      );
    void read();
    // Every change to who is in a group says so as a change to who reads its rules.
    const off = window.infinitary.events.on((event) => {
      if (event.type === "knowledge_changed") void read();
    });
    return () => {
      live = false;
      off();
    };
  }, [projects]);
  return view;
}
