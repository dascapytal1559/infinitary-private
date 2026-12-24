import { AUTOMATION_STARTS_TASK } from "@core/connection/automationCompatibility";
import { contractChange, listsChange } from "@core/connection/contractChanges";
import { HOME } from "@shared/deviceNames";
import * as m from "@shared/i18n/messages.generated";

/** A home that sets a project's icon (`project-icons.md`). */
const PROJECT_ICONS = contractChange("project-icons");
/** A home that keeps project groups (`project-groups.md`). */
const PROJECT_GROUPS = contractChange("project-groups");

/**
 * Refuses, in a view's own words, a change a home without it would take
 * wrongly or refuse in its own: a project's icon, project groups, and an
 * automation that starts a task. It runs after upstream's own refusals in
 * `ViewBackend`, and sits apart to keep viewBackend.ts, upstream's file,
 * under the size check's warning line (scripts/file-sizes.ts).
 */
export function refuseForOlderHome(
  channel: string,
  rawArgs: readonly unknown[],
  homeChanges: readonly string[] | null,
): void {
  if (channel === "inf:projects:set-icon" && !listsChange(homeChanges, PROJECT_ICONS))
    throw new Error(`Update Infinitary on ${HOME.the} before changing a project's icon here.`);
  if (channel.startsWith("inf:projects:groups") && !listsChange(homeChanges, PROJECT_GROUPS))
    throw new Error(`Update Infinitary on ${HOME.the} before changing project groups here.`);
  if (
    channel === "inf:automation:save" &&
    (rawArgs[0] as { startTask?: unknown } | undefined)?.startTask !== undefined &&
    !listsChange(homeChanges, AUTOMATION_STARTS_TASK)
  )
    throw new Error(m.automationStartTaskUpdateHome());
}
