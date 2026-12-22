import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Intent: INF-338, from what INF-337 found - macOS refused every notification
// while Settings showed them as on, since nothing read macOS's own answer;
// and INF-589, row 7 - a read that fails shows as unknown, never as allowed.

const RUN = { isolated: false, packaged: true };

describe.skipIf(process.platform !== "darwin")("macOS's own notification settings", () => {
  // UserNotifications ends a process that is no app bundle, as this one is not.
  it("a program that is no app reads as unknown, and stays up", async () => {
    const { notificationsRefused } = await import("./darwinNotificationSettings");
    expect(await notificationsRefused(RUN)).toBeNull();
  });
});

/**
 * A stand-in for koffi's view of the Objective-C runtime: each request for the
 * settings waits until `reply` answers it with a status, as UserNotifications
 * does from a thread of its own.
 */
function fakeUserNotifications() {
  const state = { status: 0, asked: 0 };
  let invoke: ((block: unknown, settings: unknown) => void) | undefined;
  const func = (name: string, result: string, args: unknown[]) => {
    if (name === "objc_getClass") return (cls: string) => ({ cls });
    if (name === "sel_registerName") return (selector: string) => selector;
    if (result === "long") return (settings: { status: number }) => settings.status;
    if (result === "void" && args.length === 3)
      return () => {
        state.asked += 1;
      };
    return (_object: unknown, selector: string) => ({ from: selector });
  };
  const koffi = {
    load: () => ({ func, symbol: (name: string) => ({ symbol: name }) }),
    proto: (signature: string) => ({ signature }),
    struct: (name: string) => ({ name }),
    pointer: (type: unknown) => ({ pointer: type }),
    register: (callback: typeof invoke) => {
      invoke = callback;
      return { registered: true };
    },
    alloc: () => ({}),
    encode: () => undefined,
    sizeof: () => 32,
  };
  return { koffi, state, reply: () => invoke?.(null, { status: state.status }) };
}

describe("what macOS answers", () => {
  const mac = fakeUserNotifications();

  beforeEach(() => {
    mac.state.asked = 0;
    vi.resetModules();
    vi.doMock("koffi", () => ({ default: mac.koffi }));
    vi.doMock("../../core/platform", () => ({ hostPlatform: () => "darwin" }));
  });
  afterEach(() => {
    vi.doUnmock("koffi");
    vi.doUnmock("../../core/platform");
    vi.resetModules();
  });

  // UNAuthorizationStatus in Apple's UNNotificationSettings.h: 0 not yet
  // asked, 1 denied, 2 authorized, 3 provisional.
  it.each([
    [0, false],
    [1, true],
    [2, false],
    [3, false],
  ])("status %i reads as refused: %s", async (status, refused) => {
    const { notificationsRefused } = await import("./darwinNotificationSettings");
    mac.state.status = status;
    const answer = notificationsRefused(RUN);
    mac.reply();
    expect(await answer).toBe(refused);
  });

  it("a Mac whose UserNotifications cannot be loaded reads as unknown", async () => {
    vi.doMock("koffi", () => ({
      default: {
        ...mac.koffi,
        load: (path: string) => {
          if (path.includes("UserNotifications"))
            throw new Error(`dlopen(${path}): image not found`);
          return mac.koffi.load();
        },
      },
    }));
    const { notificationsRefused } = await import("./darwinNotificationSettings");
    expect(await notificationsRefused(RUN)).toBeNull();
  });

  it("readings at once share one request, so no reply is left to land as the app quits", async () => {
    const { notificationsRefused } = await import("./darwinNotificationSettings");
    mac.state.status = 1;
    const both = Promise.all([notificationsRefused(RUN), notificationsRefused(RUN)]);
    mac.reply();
    expect(await both).toEqual([true, true]);
    expect(mac.state.asked).toBe(1);

    // A later reading asks again and hears what changed in System Settings.
    mac.state.status = 2;
    const later = notificationsRefused(RUN);
    mac.reply();
    expect(await later).toBe(false);
    expect(mac.state.asked).toBe(2);
  });
});
