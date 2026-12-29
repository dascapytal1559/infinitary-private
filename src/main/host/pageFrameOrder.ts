import type { PageFrames } from "./taskBrowserFrames";
import type { ProtocolSend } from "./wheelScroll";

/** How far behind the last picture an overtaken one can be. Further back, the computer's clock was set back. */
const OVERTAKEN_S = 2;

/**
 * Whether a newer picture already reached the watcher. The browser encodes
 * its stream's frames side by side, so one captured before a resize can
 * arrive after the first at the new size, even from a stream already
 * stopped, and a page at rest draws no other to replace it.
 */
export function overtaken(state: { watchedAt?: number }, capturedAt: number | undefined): boolean {
  if (capturedAt === undefined || state.watchedAt === undefined) return false;
  const behind = state.watchedAt - capturedAt;
  return behind > 0 && behind < OVERTAKEN_S;
}

/**
 * Settles once the page is on screen at its own scale after a picture at
 * another one. The browser finds which document a point belongs to by the
 * picture on screen when the page holds a frame from another site, and two
 * frames begun by the page, or six, may come before that picture is replaced
 * on a busy computer. A picture at the page's own scale is answered from the
 * screen itself, so only after it. It costs one more picture, so a page with
 * no such frame, whose every press goes to its own document, takes no second.
 */
export function drawnAtOwnScale(
  send: ProtocolSend,
  frames: PageFrames,
  /** The page's own `pageDrawn`, enough where no frame is from another site. */
  drawn: () => Promise<unknown>,
): Promise<unknown> {
  if (frames.sessions().length === 0) return drawn();
  return send("Page.captureScreenshot", { format: "jpeg", quality: 1 });
}
