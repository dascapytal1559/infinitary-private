import { join } from "node:path";
import type { AppPaths } from "../paths";
import type { StandIns } from "../standIns";
import { createManagedPolicy, type ManagedPolicyOwner } from "./managedPolicy";
import { POLICY_ADDRESS_FOLDER, policyUserAgent } from "./policyAddress";
import { policyChangeRecordPath } from "./policyChangeRecord";

/** The administrator's policy: the one a window of this home already read, or a first read of it (docs/managed-policy.md). */
export async function homePolicy(
  policy: ManagedPolicyOwner | undefined,
  standIns: StandIns,
  paths: AppPaths,
  version: string,
): Promise<ManagedPolicyOwner> {
  return (
    policy ??
    createManagedPolicy({
      standIns,
      changes: policyChangeRecordPath(paths.userData),
      address: {
        folder: join(paths.userData, POLICY_ADDRESS_FOLDER),
        userAgent: policyUserAgent(version),
      },
    })
  );
}
