import type { HostBrowserInput, HostPageEvents } from "@core/host";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  AskGrants,
  type ProtocolPage,
  protocolCommands,
  protocolMessage,
  protocolState,
} from "./pageProtocol";

/**
 * docs/task-browser.md, "Pictures for a small view": an input beside a still
 * waits for it and then lands where it was aimed. INF-1260: on a hosted Mac
 * the press at 700,500 of a sign-in page never reached the page.
 *
 * The browser is a stand-in that does what Chrome 159 did there, measured on
 * a page holding another site's frame at 0,100: it sends a press by the
 * picture on screen, which stays a still's doubled one for a while after the
 * still is answered and after the page began two frames, so the press landed
 * in the frame at 350,150.
 */

/** A still drawn without a graphics card on a busy Mac took up to this long. */
const SLOW_STILL_MS = 1_179;
/** How long after a still its picture stayed on screen, and how far apart the page's frames began. */
const ENLARGED_MS = 60;
const FRAME_MS = 8;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const after = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** `stillMs` is how long the browser takes to answer a still; without it, it never does. */
async function signInPage(stillMs?: number) {
  const landed: string[] = [];
  const asked: string[] = [];
  let answerMs = stillMs;
  let scale = 1;
  let own = Promise.resolve();
  const answers: Record<string, (params: Record<string, unknown>) => unknown> = {
    "Page.captureScreenshot": async ({ clip }) => {
      if ((clip as { scale?: number } | undefined)?.scale !== 2) return own.then(() => ({}));
      scale = 2;
      await (answerMs === undefined ? new Promise(() => undefined) : after(answerMs));
      own = after(ENLARGED_MS).then(() => {
        scale = 1;
      });
      return { data: "sharp" };
    },
    "Runtime.evaluate": ({ expression }) => {
      if (String(expression).includes("mousemove")) return { result: { objectId: "heard" } };
      return String(expression).includes("requestAnimationFrame") ? after(2 * FRAME_MS) : {};
    },
    "Page.getLayoutMetrics": () => ({ cssVisualViewport: { pageX: 0, pageY: 0 } }),
    "DOM.getNodeForLocation": () => ({ backendNodeId: 1 }),
    "DOM.getFrameOwner": () => ({ backendNodeId: 2 }),
    "Input.dispatchMouseEvent": ({ type, x, y }) => {
      // The move that only asks where the pointer arrives, before a press (pointerArrival.ts).
      if (type === "mouseMoved") {
        asked.push(`${x},${y}`);
        return {};
      }
      const [left, top] = [Number(x) / scale, Number(y) / scale];
      const inFrame = left < 400 && top >= 100 && top < 300;
      landed.push(`${type} ${inFrame ? `frame ${left},${top - 100}` : `page ${left},${top}`}`);
      return {};
    },
  };
  const shared: ProtocolPage = {
    sendTo: async <T>(method: string, params: Record<string, unknown> = {}) =>
      ((await answers[method]?.(params)) ?? {}) as T,
    // The person has not answered a dialog yet.
    events: new Proxy({} as HostPageEvents, { get: () => () => new Promise(() => undefined) }),
    onRefused: () => undefined,
    allow: () => false,
    grants: new AskGrants(),
    alive: () => true,
    url: () => "https://shop.example/",
    clipboard: { readText: () => "", keep: () => undefined, clear: () => {}, empty: () => true },
  };
  const state = protocolState(shared, { width: 1280, height: 800 });
  await state.frames.onEvent(
    "Target.attachedToTarget",
    { sessionId: "frame", targetInfo: { type: "iframe", targetId: "frame" } },
    undefined,
  );
  const page = protocolCommands(shared, state);
  const pointer = (type: "down" | "up"): HostBrowserInput => ({
    kind: "pointer",
    type,
    x: 700,
    y: 500,
    button: "left",
    clickCount: 1,
    modifiers: 0,
  });
  return {
    landed,
    asked,
    still: page.still,
    press: () => {
      void page.input(pointer("down"));
      void page.input(pointer("up"));
    },
    /** Another document opens, whose own stills the browser answers. */
    openNext: () => {
      answerMs = SLOW_STILL_MS;
      protocolMessage(shared, state, "Page.frameNavigated", { frame: { id: "next" } });
    },
    openDialog: () =>
      protocolMessage(shared, state, "Page.javascriptDialogOpening", { type: "alert" }),
  };
}

it("lands a press beside a slow still on the page, never in the frame its picture has there", async () => {
  const page = await signInPage(SLOW_STILL_MS);
  const still = page.still();
  await vi.advanceTimersByTimeAsync(20);
  page.press();

  await vi.advanceTimersByTimeAsync(5_000);
  expect(page.landed).toEqual(["mousePressed page 700,500", "mouseReleased page 700,500"]);
  expect(await still).toBe("sharp");
});

// A page stopped on a dialog never finishes a still.
it("lets a press go as a dialog opens beside a still, and at once where one is open already", async () => {
  const page = await signInPage();
  void page.still();
  page.press();
  await vi.advanceTimersByTimeAsync(20);
  expect(page.landed).toEqual([]);
  page.openDialog();
  await vi.advanceTimersByTimeAsync(0);
  expect(page.landed).toHaveLength(2);

  const stopped = await signInPage();
  stopped.openDialog();
  void stopped.still();
  stopped.press();
  await vi.advanceTimersByTimeAsync(0);
  expect(stopped.landed).toHaveLength(2);
});

// INF-1258: Chrome 159 on a hosted Mac left 60 of 60 stills unanswered whose page opened another
// document meanwhile, and the feed, which takes one at a time, took none of the next page.
it("ends a still as the page opens another document, and takes the next page's", async () => {
  const page = await signInPage();
  const overtaken = expect(page.still()).rejects.toThrow("opened another document");
  page.press();
  await vi.advanceTimersByTimeAsync(20);
  expect(page.landed).toEqual([]);
  page.openNext();
  await vi.advanceTimersByTimeAsync(1_000);
  await overtaken;
  expect(page.landed.map((each) => each.split(" ")[0])).toEqual(["mousePressed", "mouseReleased"]);

  const next = page.still();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(await next).toBe("sharp");
});

it("holds the inputs beside a still the browser never answers for ten seconds, in order, and only once", async () => {
  const page = await signInPage();
  void page.still();
  page.press();
  await vi.advanceTimersByTimeAsync(9_999);
  expect(page.landed).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect(page.landed.map((each) => each.split(" ")[0])).toEqual(["mousePressed", "mouseReleased"]);
  // The still runs on, so the browser may still draw its layout: the pointer is asked for first.
  expect(page.asked.length).toBeGreaterThan(0);

  page.press();
  await vi.advanceTimersByTimeAsync(0);
  expect(page.landed).toHaveLength(4);
});
