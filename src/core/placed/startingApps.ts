import koffi from "koffi";
import { hostPlatform } from "../platform";

/**
 * Which app a program was started for (docs/leftover-programs.md, "A program
 * an older app started"). Only macOS records it: every program a program
 * starts inherits it, and a service the system runs on an app's behalf, such
 * as a virtual machine, names that app although its parent is the system.
 */
export type StartingApps = {
  /** The app's process number, the program's own when it is its own app; undefined when unknown. */
  of(pid: number): number | undefined;
  /** A program's short name as the system lists it, or "". */
  name(pid: number): string;
};

/** Twice MAXCOMLEN and the closing byte, the longest name `proc_name` writes. */
const NAME_BYTES = 33;

function load(): StartingApps {
  const system = koffi.load("/usr/lib/libSystem.B.dylib");
  // libSystem exports this without a public header; a release without it answers nothing here.
  // i18n-exempt: a C signature for koffi
  const responsible = system.func("int responsibility_get_pid_responsible_for_pid(int pid)");
  // i18n-exempt: a C signature for koffi
  const named = system.func("int proc_name(int pid, _Out_ uint8_t *buffer, uint32_t size)");
  return {
    of: (pid) => {
      const app = responsible(pid) as number;
      return app > 0 ? app : undefined;
    },
    name: (pid) => {
      const buffer = Buffer.alloc(NAME_BYTES);
      const length = named(pid, buffer, buffer.length) as number;
      return length > 0 ? buffer.toString("utf8", 0, length) : "";
    },
  };
}

let apps: StartingApps | undefined | null = null;

/** Undefined on a system that keeps no such record, where no program is spared for its app. */
export function startingApps(): StartingApps | undefined {
  if (apps !== null) return apps;
  try {
    apps = hostPlatform() === "darwin" ? load() : undefined;
  } catch {
    apps = undefined;
  }
  return apps;
}
