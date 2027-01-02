import { FIRST_DICTATION_MOUSE_BUTTON, type MouseButtonPress } from "@shared/dictation";
import { BrowserWindow, type WebContents } from "electron";
import koffi from "koffi";
import { hostPlatform } from "../core/platform";

/**
 * Starts hearing the app's own presses and releases of the mouse buttons that
 * may dictate, and answers whether this system lets it.
 */
export type MouseButtonPresses = (heard: (press: MouseButtonPress) => void) => boolean;

const followers = new Set<WebContents>();
let hearing: boolean | undefined;

/**
 * Tells the window's page each press and release of a mouse button past the
 * fifth while the window has focus, as a key reaches only the focused window
 * (`inf:keyboard:mouse-button`; docs/composer.md, "Voice"). Chromium hands a
 * page no such button, over its own document or any frame, so the main
 * process hears them once for every window.
 */
export function followDictationMouse(
  contents: WebContents,
  presses: MouseButtonPresses = macMouseButtons,
): void {
  followers.add(contents);
  contents.once("destroyed", () => followers.delete(contents));
  hearing ??= presses((press) => {
    const focused = BrowserWindow.getFocusedWindow()?.webContents;
    if (!focused || !followers.has(focused) || focused.isDestroyed()) return;
    focused.send("inf:keyboard:mouse-button", press);
  });
}

/** NSEventTypeOtherMouseDown; NSEventTypeOtherMouseUp is the next. */
const OTHER_MOUSE_DOWN = 25;
const OTHER_MOUSE_UP = 26;

/**
 * An AppKit local monitor of the other mouse buttons: it sees only the events
 * macOS already delivers to this app, in any of its windows, and asks for no
 * permission, where a system-wide hook would ask for Input Monitoring
 * (docs/architecture.md, D-10). It hands every event on unchanged. Windows'
 * mouse messages carry no button past the fifth, and Chromium on Linux turns
 * each one into back or forward or drops it, so reaching one there would take
 * a system-wide hook: only a Mac hears them.
 */
const macMouseButtons: MouseButtonPresses = (heard) => {
  if (hostPlatform() !== "darwin") return false;
  try {
    monitor ??= watchOtherMouseButtons(heard);
    return true;
  } catch {
    return false;
  }
};

/** The monitor lives as long as the app: AppKit keeps its handler block and calls it on every press. */
let monitor: unknown;

function watchOtherMouseButtons(heard: (press: MouseButtonPress) => void): unknown {
  const objc = koffi.load("/usr/lib/libobjc.A.dylib");
  koffi.load("/System/Library/Frameworks/AppKit.framework/AppKit");
  const system = koffi.load("/usr/lib/libSystem.B.dylib");
  // i18n-exempt: C type names for koffi, read by no person
  const getClass = objc.func("objc_getClass", "void *", ["const char *"]);
  // i18n-exempt: C type names for koffi, read by no person
  const selector = objc.func("sel_registerName", "void *", ["const char *"]);
  const sendLong = objc.func("objc_msgSend", "long", ["void *", "void *"]);
  const addMonitor = objc.func("objc_msgSend", "void *", ["void *", "void *", "uint64", "void *"]);
  const typeOf = selector("type");
  const buttonOf = selector("buttonNumber");
  // A global block literal, as a compiler makes for a block that captures nothing.
  // i18n-exempt: a C prototype for koffi, read by no person
  const Handler = koffi.proto("void *InfinitaryMouseButtonHandler(void *block, void *event)");
  const Descriptor = koffi.struct("InfinitaryMouseButtonBlockDescriptor", {
    reserved: "ulong",
    size: "ulong",
  });
  const Block = koffi.struct("InfinitaryMouseButtonBlockLiteral", {
    isa: "void *",
    flags: "int",
    reserved: "int",
    invoke: koffi.pointer(Handler),
    descriptor: koffi.pointer(Descriptor),
  });
  /** BLOCK_IS_GLOBAL: never copied and never freed by the runtime. */
  const BLOCK_IS_GLOBAL = 1 << 28;
  const handler = koffi.register((_block: unknown, event: unknown) => {
    try {
      const type = sendLong(event, typeOf);
      // buttonNumber counts the left button as 0.
      const button = sendLong(event, buttonOf) + 1;
      if (button >= FIRST_DICTATION_MOUSE_BUTTON)
        heard({ button, down: type === OTHER_MOUSE_DOWN });
    } catch {
      // A press the page never hears is better than an event AppKit never gets back.
    }
    return event;
  }, koffi.pointer(Handler));
  const descriptor = koffi.alloc(Descriptor, 1);
  koffi.encode(descriptor, Descriptor, { reserved: 0, size: koffi.sizeof(Block) });
  const block = koffi.alloc(Block, 1);
  koffi.encode(block, Block, {
    isa: system.symbol("_NSConcreteGlobalBlock"),
    flags: BLOCK_IS_GLOBAL,
    reserved: 0,
    invoke: handler,
    descriptor,
  });
  const mask = (1n << BigInt(OTHER_MOUSE_DOWN)) | (1n << BigInt(OTHER_MOUSE_UP));
  const made = addMonitor(
    getClass("NSEvent"),
    selector("addLocalMonitorForEventsMatchingMask:handler:"),
    mask,
    block,
  );
  if (made == null) throw new Error("AppKit made no mouse button monitor");
  return { made, handler, descriptor, block };
}
