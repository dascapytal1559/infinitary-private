import { type PolicyIo, readRegistryKey, systemPolicyIo } from "../../core/policy/readPolicy";

/** Windows Settings → System → Notifications, which holds both switches read here. */
export const WINDOWS_NOTIFICATION_SETTINGS_URL = "ms-settings:notifications";

/** The Notifications switch at the top of that page, for every app at once. */
const EVERY_APP_KEY = "Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications";

/** One app's switch in that page's list, under the AppUserModelID it posts as. */
const appKey = (appId: string) =>
  `Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\${appId}`;

let ownIo: PolicyIo | undefined;

/** One reader for the run, so a `reg` refused once goes straight to PowerShell after. */
function systemIo(): PolicyIo {
  ownIo ??= systemPolicyIo();
  return ownIo;
}

/**
 * Whether Windows refuses the notifications this app posts as `appId`
 * (docs/view.md, "Notifications"): true while either switch on Windows
 * Settings' Notifications page is off, which Windows saves as a REG_DWORD of
 * 0 under the person's own hive. A switch never changed is not saved, and
 * Windows then shows the notifications. Null when the registry could not be
 * read, so a failed read never passes for an allowed one.
 */
export async function windowsNotificationsRefused(
  appId: string,
  io: PolicyIo = systemIo(),
): Promise<boolean | null> {
  try {
    const [everyApp, app] = await Promise.all([
      readRegistryKey(io, ["HKCU"], EVERY_APP_KEY),
      readRegistryKey(io, ["HKCU"], appKey(appId)),
    ]);
    const everyAppValues = everyApp.get("HKCU");
    const appValues = app.get("HKCU");
    if (everyAppValues?.ToastEnabled === false || appValues?.Enabled === false) return true;
    return everyAppValues === undefined || appValues === undefined ? null : false;
  } catch {
    return null;
  }
}
