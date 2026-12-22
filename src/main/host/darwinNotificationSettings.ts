import { settingFrom } from "@shared/envSettings";
import koffi from "koffi";
import { hostPlatform } from "../../core/platform";
import { windowsNotificationsRefused } from "./windowsNotificationSettings";

/** UNAuthorizationStatusDenied */
const DENIED = 1;

/** The app's page in System Settings → Notifications, on every macOS the app runs on. */
export function notificationSettingsUrl(appId: string): string {
  return `x-apple.systempreferences:com.apple.preference.notifications?id=${appId}`;
}

/**
 * Whether macOS or Windows refuses this app's notifications (docs/view.md,
 * "Notifications"). On a Mac it reads UserNotifications' own settings:
 * Electron reads no permission, and `Notification.isSupported()` stays true
 * while macOS shows nothing. Windows answers from its Notifications
 * switches (`windowsNotificationsRefused`), for the AppUserModelID the app
 * set at start. Reading never asks the person. False on Linux, which keeps
 * no one such switch, and wherever the system does not say it refuses, such
 * as before macOS's first ask; null when the system could not be read, so
 * a failed read never passes for an allowed one.
 *
 * An isolated run posts nothing, so it reads nothing either. A development
 * or test run stands in the system's answer with
 * INFINITARY_NOTIFICATIONS_REFUSED, 1 for a refusal and unknown for a failed
 * read, read on every call so a test can change it the way a person changes
 * System Settings.
 */
export async function notificationsRefused(run: {
  isolated: boolean;
  packaged: boolean;
  windowsAppId?: string | undefined;
}): Promise<boolean | null> {
  if (!run.packaged) {
    const standIn = settingFrom(process.env, "NOTIFICATIONS_REFUSED")?.trim();
    if (standIn === "1") return true;
    if (standIn === "unknown") return null;
  }
  if (run.isolated) return false;
  if (hostPlatform() === "win32")
    return run.windowsAppId ? windowsNotificationsRefused(run.windowsAppId) : null;
  if (hostPlatform() !== "darwin") return false;
  try {
    readStatus ??= bindUserNotifications();
    const status = await readStatus();
    return status === undefined ? null : status === DENIED;
  } catch {
    return null;
  }
}

/** One binding per process: koffi registers its types once, and the block lives as long. */
let readStatus: (() => Promise<number | undefined>) | undefined;

function bindUserNotifications(): () => Promise<number | undefined> {
  const objc = koffi.load("/usr/lib/libobjc.A.dylib");
  koffi.load("/System/Library/Frameworks/UserNotifications.framework/UserNotifications");
  const system = koffi.load("/usr/lib/libSystem.B.dylib");
  // i18n-exempt: a C type
  const getClass = objc.func("objc_getClass", "void *", ["const char *"]);
  // i18n-exempt: a C type
  const selector = objc.func("sel_registerName", "void *", ["const char *"]);
  const send = objc.func("objc_msgSend", "void *", ["void *", "void *"]);
  const sendLong = objc.func("objc_msgSend", "long", ["void *", "void *"]);
  const sendBlock = objc.func("objc_msgSend", "void", ["void *", "void *", "void *"]);
  // i18n-exempt: a C declaration, read by no one
  const Reply = koffi.proto(
    "void InfinitaryNotificationSettingsReply(void *block, void *settings)",
  );
  const Descriptor = koffi.struct("InfinitaryNotificationSettingsBlockDescriptor", {
    reserved: "ulong",
    size: "ulong",
  });
  const Block = koffi.struct("InfinitaryNotificationSettingsBlock", {
    isa: "void *",
    flags: "int",
    reserved: "int",
    invoke: koffi.pointer(Reply),
    descriptor: koffi.pointer(Descriptor),
  });
  /** BLOCK_IS_GLOBAL: never copied and never freed by the runtime. */
  const BLOCK_IS_GLOBAL = 1 << 28;
  let answer: ((status: number) => void) | undefined;
  // macOS answers on a thread of its own, which koffi holds until this
  // returns, so the settings object is still alive to read here.
  const callback = koffi.register((_block: unknown, settings: unknown) => {
    answer?.(Number(sendLong(settings, selector("authorizationStatus"))));
  }, koffi.pointer(Reply));
  const descriptor = koffi.alloc(Descriptor, 1);
  koffi.encode(descriptor, Descriptor, { reserved: 0, size: koffi.sizeof(Block) });
  const block = koffi.alloc(Block, 1);
  koffi.encode(block, Block, {
    isa: system.symbol("_NSConcreteGlobalBlock"),
    flags: BLOCK_IS_GLOBAL,
    reserved: 0,
    invoke: callback,
    descriptor,
  });

  const readOnce = () =>
    new Promise<number | undefined>((resolve) => {
      // currentNotificationCenter raises an Objective-C exception, which ends
      // the process, in a program that is no app bundle.
      const bundle = send(getClass("NSBundle"), selector("mainBundle"));
      if (send(bundle, selector("bundleIdentifier")) == null) return resolve(undefined);
      const center = send(
        getClass("UNUserNotificationCenter"),
        selector("currentNotificationCenter"),
      );
      answer = resolve;
      sendBlock(center, selector("getNotificationSettingsWithCompletionHandler:"), block);
    });

  // One reading at a time, which every caller meanwhile shares: a second
  // reply that lands after its caller was answered, as the app quits, finds
  // Node gone and koffi aborts the process.
  let reading: Promise<number | undefined> | undefined;
  return () => {
    reading ??= readOnce().finally(() => {
      reading = undefined;
    });
    return reading;
  };
}
