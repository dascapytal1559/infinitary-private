import { describe, expect, it } from "vitest";
import { type PolicyIo, systemPolicyIo } from "../../core/policy/readPolicy";
import { windowsNotificationsRefused } from "./windowsNotificationSettings";

// Intent: INF-589, row 7 - the captain left it to Kun's call, which reads
// Windows' notification switches too, and shows a read that fails as unknown
// rather than as allowed.

const APP_ID = "com.getinfinitary.infinitary";
const CURRENT_VERSION = "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion";
const EVERY_APP = `${CURRENT_VERSION}\\PushNotifications`;
const SETTINGS = `${CURRENT_VERSION}\\Notifications\\Settings`;
const APP = `${SETTINGS}\\${APP_ID}`;

/** What reg.exe prints for a key that is not there, or when it is blocked, in the system's language. */
const NOT_FOUND = { code: 1, stdout: "" };

/** reg.exe's answer: the key's line, its values, then each subkey's line, in CRLF lines. */
const regAnswer = (...lines: string[]) => ({ code: 0, stdout: ["", ...lines, ""].join("\r\n") });

const parents = {
  [CURRENT_VERSION]: regAnswer(
    CURRENT_VERSION,
    `${CURRENT_VERSION}\\Explorer`,
    `${CURRENT_VERSION}\\Notifications`,
    `${CURRENT_VERSION}\\PushNotifications`,
  ),
  [SETTINGS]: regAnswer(
    SETTINGS,
    "    NOC_GLOBAL_SETTING_ALLOW_TOASTS_ABOVE_LOCK    REG_DWORD    0x1",
    "",
    `${SETTINGS}\\Microsoft.Windows.Explorer`,
    `${SETTINGS}\\${APP_ID}`,
  ),
};

/** Windows as reg.exe reads it, the keys by full name; PowerShell refuses too. */
function windows(keys: Record<string, { code: number; stdout: string }>): PolicyIo {
  const answers: Record<string, { code: number; stdout: string }> = { ...parents, ...keys };
  const io = {
    ...systemPolicyIo(),
    reg: "C:\\Windows\\System32\\reg.exe",
    powershell: "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    run: async (file: string, args: readonly string[]) =>
      file === io.powershell ? NOT_FOUND : (answers[args[1] ?? ""] ?? NOT_FOUND),
  };
  return io;
}

const everyAppOn = regAnswer(EVERY_APP, "    ToastEnabled    REG_DWORD    0x1");
const everyAppOff = regAnswer(EVERY_APP, "    ToastEnabled    REG_DWORD    0x0");
const appOn = regAnswer(APP, "    ShowInActionCenter    REG_DWORD    0x1");
const appOff = regAnswer(APP, "    Enabled    REG_DWORD    0x0");

describe("Windows' own notification switches", () => {
  it("Notifications off for Infinitary reads as refused", async () => {
    const io = windows({ [EVERY_APP]: everyAppOn, [APP]: appOff });
    expect(await windowsNotificationsRefused(APP_ID, io)).toBe(true);
  });

  it("Notifications off for every app reads as refused", async () => {
    const io = windows({ [EVERY_APP]: everyAppOff, [APP]: appOn });
    expect(await windowsNotificationsRefused(APP_ID, io)).toBe(true);
  });

  it("both switches on reads as not refused", async () => {
    const io = windows({ [EVERY_APP]: everyAppOn, [APP]: appOn });
    expect(await windowsNotificationsRefused(APP_ID, io)).toBe(false);
  });

  it("an app whose switch was never changed has no key, and reads as not refused", async () => {
    const io = windows({
      [EVERY_APP]: everyAppOn,
      [SETTINGS]: regAnswer(SETTINGS, "", `${SETTINGS}\\Microsoft.Windows.Explorer`),
    });
    expect(await windowsNotificationsRefused(APP_ID, io)).toBe(false);
  });

  it("reads the switch under the AppUserModelID the app posts as, not another flavor's", async () => {
    const io = windows({ [EVERY_APP]: everyAppOn, [APP]: appOff });
    expect(await windowsNotificationsRefused("com.getinfinitary.infinitary.dev", io)).toBe(false);
  });

  it("a registry neither reg.exe nor PowerShell reads is unknown, never allowed", async () => {
    const io = windows({ [CURRENT_VERSION]: NOT_FOUND, [SETTINGS]: NOT_FOUND });
    expect(await windowsNotificationsRefused(APP_ID, io)).toBeNull();
  });
});
