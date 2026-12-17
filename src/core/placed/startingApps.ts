import koffi from "koffi";
import { hostPlatform } from "../platform";
import { under } from "./workingFolders";

/**
 * Which app a program was started for (docs/leftover-programs.md, "A program
 * another app started"). Only macOS records it: every program a program
 * starts inherits it, and a service the system runs on an app's behalf, such
 * as a virtual machine, names that app although its parent is the system.
 */
export type StartingApps = {
  /** The app's process number, the program's own when it is its own app; undefined when unknown. */
  of(pid: number): number | undefined;
  /** A program's short name as the system lists it, or "". */
  name(pid: number): string;
  /** Whether the program runs from a macOS `.app` bundle outside `folders`. */
  isExternalApp?(pid: number, folders: readonly string[]): boolean;
};

/** Twice MAXCOMLEN and the closing byte, the longest name `proc_name` writes. */
const NAME_BYTES = 33;
/** PROC_PIDPATHINFO_MAXSIZE in <libproc.h>, required by `proc_pidpath`. */
const PATH_BYTES = 4096;

/**
 * Whether an executable path lives inside a macOS `.app` bundle
 * (`<App>.app/Contents/MacOS/...`), outside the task's own folders.
 * Nested `.xpc` and `.appex` plugins under `Contents/XPCServices/` or
 * `Contents/PlugIns/` are not matched.
 */
export function isExternalAppPath(path: string, folders: readonly string[] = []): boolean {
  return /^\/(?:.+\/)?[^/]+\.app\/Contents\/MacOS\/.+/.test(path) && !under(path, folders, "/");
}

function load(): StartingApps {
  const system = koffi.load("/usr/lib/libSystem.B.dylib");
  // libSystem exports this without a public header; a release without it answers nothing here.
  // i18n-exempt: a C signature for koffi
  const responsible = system.func("int responsibility_get_pid_responsible_for_pid(int pid)");
  // i18n-exempt: a C signature for koffi
  const named = system.func("int proc_name(int pid, _Out_ uint8_t *buffer, uint32_t size)");
  // i18n-exempt: a C signature for koffi
  const executablePath = system.func(
    "int proc_pidpath(int pid, _Out_ uint8_t *buffer, uint32_t size)",
  );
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
    isExternalApp: (pid, folders) => {
      const buffer = Buffer.alloc(PATH_BYTES);
      const length = executablePath(pid, buffer, buffer.length) as number;
      return (
        length > 0 &&
        length <= buffer.length &&
        isExternalAppPath(buffer.toString("utf8", 0, length), folders)
      );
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
