import type { HostPageEvents } from "@core/host";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  AskGrants,
  type ProtocolPage,
  type ProtocolState,
  protocolCommands,
  protocolMessage,
  protocolState,
} from "./pageProtocol";
import { inputsBesideStill } from "./pageStill";
import type { SessionSend } from "./taskBrowserFrames";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

// docs/task-browser.md, "Pictures for a small view": an input waits for a
// still at most a second, and a page stopped on a dialog never ends one.
it("sends a press and its release one second into a still that never ends, in order", async () => {
  const sent: unknown[] = [];
  const send: SessionSend = async <T>(_method: string, params?: Record<string, unknown>) => {
    sent.push(params?.type);
    return {} as T;
  };
  const state = {
    still: new Promise<void>(() => undefined),
    besideStill: new Set<Promise<void>>(),
  } as ProtocolState;
  const input = inputsBesideStill(send, state);
  const press = input("Input.dispatchMouseEvent", { type: "mousePressed" });
  const release = input("Input.dispatchMouseEvent", { type: "mouseReleased" });

  await vi.advanceTimersByTimeAsync(999);
  expect(sent).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect(sent).toEqual(["mousePressed", "mouseReleased"]);
  await Promise.all([press, release]);
});

// Chrome 159 never answered a screenshot taken while its document changed,
// leaving the next page without a still of its own (docs/task-browser.md).
it("ends a still as the page opens another document, and takes the next page's", async () => {
  let first = true;
  const page: ProtocolPage = {
    sendTo: async <T>(method: string) => {
      if (method === "Page.getLayoutMetrics")
        return { cssVisualViewport: { pageX: 0, pageY: 0 } } as T;
      if (method === "Page.captureScreenshot") {
        if (!first) return { data: "sharp" } as T;
        first = false;
        return new Promise<T>(() => undefined);
      }
      return {} as T;
    },
    events: new Proxy({} as HostPageEvents, { get: () => () => undefined }),
    onRefused: () => undefined,
    allow: () => false,
    grants: new AskGrants(),
    alive: () => true,
    url: () => "https://shop.example/",
    clipboard: { readText: () => "", keep: () => undefined, clear: () => {}, empty: () => true },
  };
  const state = protocolState(page, { width: 1280, height: 800 });
  const commands = protocolCommands(page, state);
  const interrupted = expect(commands.still()).rejects.toThrow("opened another document");
  await vi.advanceTimersByTimeAsync(0);
  protocolMessage(page, state, "Page.frameNavigated", { frame: { id: "next" } });
  await interrupted;
  expect(await commands.still()).toBe("sharp");
});
