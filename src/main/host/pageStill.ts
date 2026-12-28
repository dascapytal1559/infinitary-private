import type { ProtocolState } from "./pageProtocol";
import type { SessionSend } from "./taskBrowserFrames";
import type { ProtocolSend } from "./wheelScroll";

/**
 * The sharp still of a resting page (docs/task-browser.md, "Pictures for a
 * small view"). The picture stream always sends one pixel per point, so the
 * browser's own screenshot takes it, scaled as it is drawn: the page sees no
 * resize and no other pixel ratio. While it runs the browser holds the
 * page's layout and puts back at its end the one it found, so a resize sent
 * meanwhile would be lost. A page that holds a frame from another site has its
 * pointer sent to a document by the picture last on screen, so a press beside
 * a still, or just after it, lands where the enlarged picture has that point,
 * often inside the frame. So a still and each of these wait for one another.
 */

/** The watched page's pictures: sharp enough to read, small enough to stream. */
export const WATCH_QUALITY = 80;
/** A still's pixels per point. */
const STILL_SCALE = 2;
/**
 * How long after its start a still lets go of the resizes, inputs and
 * crewmate's pictures that wait for it, so one the browser never answers holds
 * them once and not for good. A busy Mac drawing without its graphics card
 * takes over a second for one, and a press let go into it lands elsewhere.
 */
const STILL_HOLD_MS = 10_000;

/** Whether a frame of the page's stream caught the last still being drawn: it is that much larger than the page was. */
export function stillFrame(
  state: Pick<ProtocolState, "size" | "stillOf">,
  frame: { deviceWidth?: number; deviceHeight?: number } | undefined,
): boolean {
  const { size, stillOf } = state;
  if (!stillOf || (frame?.deviceWidth === size.width && frame.deviceHeight === size.height))
    return false;
  return (
    frame?.deviceWidth === stillOf.width * STILL_SCALE &&
    frame.deviceHeight === stillOf.height * STILL_SCALE
  );
}

/**
 * Waits until the running still ends or lets go (`takeStill`). Nothing to
 * wait for when none runs, so a caller goes on at once and no still slips in
 * before it.
 */
export function stillDone(state: ProtocolState): Promise<void> | undefined {
  return state.still?.done;
}

/** Runs what a still would spoil, never beside one: a crewmate's picture. */
export async function besideStill<T>(state: ProtocolState, take: () => Promise<T>): Promise<T> {
  const waiting = stillDone(state);
  if (waiting) await waiting;
  return holdingStill(state, take);
}

/** Runs what already waited for a still, at once, and keeps the next still until it ends. */
function holdingStill<T>(state: ProtocolState, take: () => Promise<T>): Promise<T> {
  const taking = take();
  const ended = taking
    .catch(() => undefined)
    .then(() => {
      state.besideStill.delete(ended);
    });
  state.besideStill.add(ended);
  return taking;
}

/** Whether a protocol command is an input: a press, a key, a wheel or typed words. */
export function isInput(method: string): boolean {
  return method.startsWith("Input."); // i18n-exempt: the protocol's own name for its inputs
}

/**
 * The page's protocol with every input kept from a still, the captain's and
 * the crewmate's. Inputs go in the order they came: while one waits, a later
 * one waits behind it, so a release never overtakes its press.
 */
export function inputsBesideStill(send: SessionSend, state: ProtocolState): SessionSend {
  let last: Promise<void> | undefined;
  return async <T = Record<string, unknown>>(
    method: string,
    params?: Record<string, unknown>,
    sessionId?: string,
  ): Promise<T> => {
    if (!isInput(method)) return send<T>(method, params, sessionId);
    const before = last ?? stillDone(state);
    if (before) {
      const turn = before.then(() => undefined);
      last = turn;
      await turn;
      if (last === turn) last = undefined;
    }
    return holdingStill(state, () => send<T>(method, params, sessionId));
  };
}

/** Waits for what `run` asks of the browser, and refuses once a call of what it adds to `ends`: the browser never answers it then. */
export async function endedBy<T>(
  ends: Set<() => void>,
  reason: string,
  run: () => Promise<T>,
): Promise<T> {
  let end = (): void => undefined;
  const ended = new Promise<never>((_resolve, reject) => {
    end = () => reject(new Error(reason));
  });
  ends.add(end);
  try {
    return await Promise.race([run(), ended]);
  } finally {
    ends.delete(end);
  }
}

/** The visible page at two pixels per point, or nothing when the page changed its size meanwhile. */
export async function takeStill(
  send: ProtocolSend,
  state: ProtocolState,
  after: {
    layOut: () => Promise<unknown>;
    drawn: () => Promise<unknown>;
    restream: () => Promise<unknown>;
  },
): Promise<string | undefined> {
  // Nothing is awaited when nothing runs, so whatever is asked for next finds this still.
  while (state.besideStill.size > 0) await Promise.all(state.besideStill);
  if (state.still) return undefined;
  let letGo = (): void => undefined;
  const done = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  const held = setTimeout(letGo, STILL_HOLD_MS);
  state.still = { done, letGo };
  // A page stopped on a dialog may never finish a still.
  if (state.dialogs.size > 0) letGo();
  const size = state.size;
  state.stillOf = size;
  // Chrome 159 never answers a screenshot of a page that opens another
  // document meanwhile, and one unanswered would keep every later still away.
  const ofThisDocument = <T>(run: () => Promise<T>): Promise<T> =>
    // i18n-exempt: a refusal the picture's sender drops unread
    endedBy(state.stillPictures, "opened another document", run);
  let answered = false;
  try {
    const { cssVisualViewport: view } = await send<{
      cssVisualViewport: { pageX: number; pageY: number };
    }>("Page.getLayoutMetrics");
    const { data } = await ofThisDocument(() =>
      send<{ data: string }>("Page.captureScreenshot", {
        format: "jpeg",
        quality: WATCH_QUALITY,
        clip: {
          x: view.pageX,
          y: view.pageY,
          width: size.width,
          height: size.height,
          scale: STILL_SCALE,
        },
      }),
    );
    answered = true;
    return state.size === size ? data : undefined;
  } finally {
    // One that stopped waiting for this still ran beside it. A resize was
    // undone as the still ended; a picture may leave the page at the still's scale,
    // and so may a screenshot never answered, which puts no layout back.
    const beside = state.besideStill.size > 0;
    if (beside) await Promise.all(state.besideStill);
    if (beside || !answered || state.size !== size) await after.layOut().catch(() => undefined);
    // Until the page is drawn at its own scale again, the browser still sends
    // a press elsewhere, and a stream's first frame is one scaled down from the still.
    await ofThisDocument(after.drawn).catch(() => undefined);
    clearTimeout(held);
    state.still = undefined;
    letGo();
    // What the page drew as the still began may have reached the stream at the
    // still's size alone, and a page that rests again draws no other frame.
    await after.restream().catch(() => undefined);
  }
}
