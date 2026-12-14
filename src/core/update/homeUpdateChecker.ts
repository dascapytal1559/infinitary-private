import { execFile } from "node:child_process";
import type { HostCapabilities } from "../host";
import { hostEnv } from "../hostEnv";
import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import type { ManagedPolicyOwner } from "../policy/managedPolicy";
import { channelPolicyOf } from "./channelLock";
import { createInstalledUpdateChecker } from "./updateChecker";
import { crewWorkFor } from "./updateWork";

/**
 * The home's update checker, saving running crew work before an update
 * replaces the copy and following any channel locked by managed policy
 * (docs/alpha.md, docs/managed-policy.md).
 */
export function startHomeUpdateChecker({
  host,
  supervisor,
  policy,
  quiet,
}: {
  host: Pick<
    HostCapabilities,
    "app" | "macUpdates" | "openExternal" | "relaunch" | "endForInstaller"
  >;
  supervisor: Pick<CrewSupervisor, "updates">;
  policy: ManagedPolicyOwner;
  /** Whether nothing is working here now; only a build of the fork acts on it. */
  quiet: () => boolean;
}) {
  return createInstalledUpdateChecker({
    app: host.app,
    ...(host.macUpdates ? { macDriver: host.macUpdates } : {}),
    openExternal: (url) => host.openExternal(url),
    ...(host.relaunch ? { relaunch: host.relaunch } : {}),
    ...(host.endForInstaller ? { endForInstaller: host.endForInstaller } : {}),
    // This computer's crew saves its running work before an update
    // replaces the copy (docs/alpha.md, "Saving work before an update").
    work: crewWorkFor(supervisor.updates),
    // An update channel the organization locks is the one read (docs/managed-policy.md).
    policy: channelPolicyOf(policy),
    quiet,
    ...(host.app.packaged && host.app.platform === "darwin" ? { notify: postNotice } : {}),
  });
}

/**
 * A macOS notification from this program, which may have no window: the words
 * go as the script's argument, never into the script.
 */
function postNotice(words: string): void {
  // i18n-exempt: AppleScript, whose one word a person sees is the app's name
  const script = [
    "on run argv",
    'display notification (item 1 of argv) with title "Infinitary"',
    "end run",
  ];
  execFile(
    "/usr/bin/osascript",
    [...script.flatMap((line) => ["-e", line]), words],
    { env: hostEnv() },
    (error) => {
      if (error) console.warn("[update] could not post the notification:", error);
    },
  );
}
