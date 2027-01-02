import { EventEmitter } from "node:events";
import type { MouseButtonPress } from "@shared/dictation";
import type { WebContents } from "electron";
import { describe, expect, it, vi } from "vitest";

const focus = vi.hoisted(() => ({ window: null as { webContents: unknown } | null }));
vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => focus.window } }));
vi.mock("koffi", () => ({ default: {} }));

const { followDictationMouse } = await import("./dictationMouse");

/** A window's page that records what the main process sends it. */
function page() {
  const sent: unknown[][] = [];
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    send: (...message: unknown[]) => sent.push(message),
  });
  return { contents: contents as unknown as WebContents, sent, window: { webContents: contents } };
}

/**
 * A mouse button past the fifth reaches only the focused window's page, as a
 * key does (docs/composer.md, "Voice").
 */
describe("followDictationMouse", () => {
  it("tells the focused window's page, and no page once that window is gone", () => {
    let heard: ((press: MouseButtonPress) => void) | undefined;
    const presses = vi.fn((listener: (press: MouseButtonPress) => void) => {
      heard = listener;
      return true;
    });
    const home = page();
    const overlay = page();
    followDictationMouse(home.contents, presses);
    followDictationMouse(overlay.contents, presses);
    expect(presses).toHaveBeenCalledTimes(1);

    focus.window = overlay.window;
    heard?.({ button: 6, down: true });
    focus.window = home.window;
    heard?.({ button: 6, down: false });
    expect(overlay.sent).toEqual([["inf:keyboard:mouse-button", { button: 6, down: true }]]);
    expect(home.sent).toEqual([["inf:keyboard:mouse-button", { button: 6, down: false }]]);

    (home.contents as unknown as EventEmitter).emit("destroyed");
    heard?.({ button: 6, down: true });
    focus.window = page().window;
    heard?.({ button: 6, down: true });
    expect(home.sent).toHaveLength(1);
  });
});
