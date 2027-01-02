import childProcess from "node:child_process";
import { createRequire, syncBuiltinESMExports } from "node:module";
import type { Worker } from "node:worker_threads";
import { closeKoffi, KOFFI_GATE_SOURCE, newKoffiGate } from "./freeze/koffiGate";
import { koffiEntry } from "./koffiEntry";
import { loadBinProgram } from "./loadBin";
import { hostPlatform } from "./platform";

/**
 * On Linux, a program the app starts holds only its standard streams and the
 * descriptors its start names (docs/architecture.md section 17).
 *
 * Node opens its own descriptors so that a started program lets go of them,
 * but Chromium, in the same process, does not, and there Node closes nothing
 * else in the program. So every descriptor above 2 is marked to close as a
 * program takes over, in the copy of the process the program starts in: each
 * start arms its thread, and the library this build ships
 * (scripts/program-descriptors.c) has the system mark them in each copy an
 * armed thread makes, as it is made. A descriptor another thread opens at
 * that moment is marked in the copy or is not in it at all. A start that names a descriptor still hands it on:
 * libuv unmarks what it was given, in the program alone. Without the library,
 * every descriptor is marked in the process itself right before each start,
 * and one another thread opens between the mark and the start can still pass.
 * A Mac and Windows hand on only what is named by themselves.
 *
 * The rule stands in Node's own start, which every way of starting a program
 * goes through, so a library's starts are covered as the app's own are. Each
 * thread has its own copy of Node's modules, so a thread that starts programs
 * takes the rule for itself (`descriptorsForThread`).
 */

/** The name scripts/build-load-supervisor.ts builds it by. */
const LIBRARY = "infinitary-program-descriptors.so";

type NodeStarts = Pick<
  typeof childProcess,
  "ChildProcess" | "execFileSync" | "execSync" | "spawnSync"
>;
type Koffi = typeof import("koffi");
/** Readies one start, and gives what undoes that once it has started. */
type Readying = () => (() => void) | undefined;

/**
 * `descriptorMarker(koffi)` answers the marking in the process itself, and
 * `descriptorArming(koffi, library)` the arming of the thread for the copy.
 * `descriptorRule(koffi, library)` readies each start by the library and,
 * where it cannot load, by the marking, and says so once.
 * `beforeEachStart(starts, readying)` has every start of that thread's
 * `node:child_process` run it first, until it once fails: a system that
 * refuses it still starts programs, and the log says so once for each thread.
 */
// i18n-exempt: code the programs' thread runs too, never shown to a person
const SOURCE = String.raw`
function descriptorMarker(koffi) {
  const F_GETFD = 1, F_SETFD = 2, FD_CLOEXEC = 1, CLOSE_RANGE_CLOEXEC = 4;
  const libc = koffi.load("libc.so.6");
  const fcntl = libc.func("int fcntl(int fd, int command, ...)");
  let closeRange;
  // Not in a libc before 2.34; a kernel before 5.11 has no such flag and refuses the call.
  try { closeRange = libc.func("int close_range(unsigned int first, unsigned int last, int flags)"); } catch {}
  const { readdirSync } = require("node:fs");
  return () => {
    if (closeRange && closeRange(3, 0xffffffff, CLOSE_RANGE_CLOEXEC) === 0) return;
    closeRange = undefined;
    for (const name of readdirSync("/proc/self/fd")) {
      const fd = Number(name);
      if (fd < 3) continue;
      const flags = fcntl(fd, F_GETFD);
      if (flags >= 0 && !(flags & FD_CLOEXEC)) fcntl(fd, F_SETFD, "int", flags | FD_CLOEXEC);
    }
  };
}
function descriptorArming(koffi, library) {
  const shipped = koffi.load(library);
  const refused = shipped.func("int infinitary_descriptors_refused(void)")();
  if (refused !== 0) throw new Error("the system refused its handler (" + refused + ")");
  const arm = shipped.func("void infinitary_descriptors_arm(int on)");
  const disarm = () => arm(0);
  return () => {
    arm(1);
    return disarm;
  };
}
function descriptorRule(koffi, library) {
  if (library) {
    try {
      return descriptorArming(koffi, library);
    } catch (error) {
      console.warn("[program-descriptors] marking before each start, " + library + ": " + error.message);
    }
  }
  const mark = descriptorMarker(koffi);
  return () => {
    mark();
    return undefined;
  };
}
function beforeEachStart(starts, readying) {
  let refused = false;
  const around = (start) => {
    let started;
    if (!refused) {
      try {
        started = readying();
      } catch (error) {
        refused = true;
        console.warn("[program-descriptors] off: " + error.message);
      }
    }
    try {
      return start();
    } finally {
      if (started) started();
    }
  };
  const starting = starts.ChildProcess.prototype.spawn;
  starts.ChildProcess.prototype.spawn = function (options) {
    return around(() => starting.call(this, options));
  };
  // Node's waiting starts never make a ChildProcess.
  for (const name of ["spawnSync", "execSync", "execFileSync"]) {
    const start = starts[name];
    starts[name] = function (...words) {
      return around(() => start.apply(this, words));
    };
  }
}
`;

// i18n-exempt: code, which no person reads
const { beforeEachStart, descriptorRule, ...source } = new Function(
  "require",
  `${SOURCE}\nreturn { descriptorMarker, descriptorRule, beforeEachStart };`,
)(createRequire(import.meta.url)) as {
  descriptorMarker: (koffi: Koffi) => () => void;
  descriptorRule: (koffi: Koffi, library: string | undefined) => Readying;
  beforeEachStart: (starts: NodeStarts, readying: Readying) => void;
};

/** Marks every descriptor of this process above 2, through this koffi. */
export const { descriptorMarker } = source;

let on = false;
let library: string | undefined;

/**
 * Has every program this process starts from here on hold only what its start
 * names, through the library in `shipped`'s load-bin, or by marking before each
 * start without one. Costs nothing before the first start, which loads koffi.
 */
export function giveProgramsOnlyTheirDescriptors(
  shipped?: Parameters<typeof loadBinProgram>[0],
): void {
  if (hostPlatform() !== "linux" || on) return;
  on = true;
  library = shipped && loadBinProgram(shipped, LIBRARY);
  let readying: Readying | undefined;
  beforeEachStart(childProcess, () => {
    readying ??= descriptorRule(createRequire(import.meta.url)("koffi") as Koffi, library);
    return readying();
  });
  // Reaches the modules that already imported a waiting start by its name.
  syncBuiltinESMExports();
}

/**
 * The same rule for a thread that starts programs: run in the thread before
 * its own code, with `descriptorsForThread()` as its `workerData.descriptors`.
 */
// i18n-exempt: the thread's own source, which no person reads
export const THREAD_DESCRIPTORS_SOURCE = `
${KOFFI_GATE_SOURCE}
${SOURCE}
{
  const given = require("node:worker_threads").workerData?.descriptors;
  if (given) {
    const inside = (work) => insideKoffi(given.koffiGate, work);
    let readying;
    beforeEachStart(require("node:child_process"), () =>
      inside(() => {
        readying = readying || descriptorRule(require(given.koffiPath), given.library);
        const started = readying();
        return started && (() => inside(started));
      }),
    );
  }
}
`;

export type ThreadDescriptors = { koffiPath: string; koffiGate: Int32Array; library?: string };

/** What such a thread is handed; undefined where the rule is not on. */
export function descriptorsForThread(): ThreadDescriptors | undefined {
  const koffiPath = on ? koffiEntry() : undefined;
  if (koffiPath === undefined) return undefined;
  return { koffiPath, koffiGate: newKoffiGate(), ...(library ? { library } : {}) };
}

/** The most the process's end waits for the thread to leave koffi, whose calls here take microseconds. */
const KOFFI_LEAVE_WAIT_MS = 1_000;

/** Holds the process's end until `thread` is out of koffi, where ending it would abort the process. */
export function endAfterKoffi(thread: Worker, given: ThreadDescriptors | undefined): void {
  if (!given) return;
  const leave = () => void closeKoffi(given.koffiGate, KOFFI_LEAVE_WAIT_MS);
  process.on("exit", leave);
  thread.once("exit", () => process.off("exit", leave));
}
