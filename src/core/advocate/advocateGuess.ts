import { mkdir, readFile, stat } from "node:fs/promises";
import { basename, dirname } from "node:path";
import {
  ADVOCATE_MARKS_MAX_BYTES,
  type AdvocateGuessView,
  type AdvocateMark,
  advocateMarksIn,
} from "@shared/advocateGuess";
import { type FolderWatcher, watchFolder } from "../folderWatch";
import type { SettingsStore } from "../storage/settingsStore";

type AdvocateGuessDeps = {
  /** The marks file, which the program that guesses replaces whole; the app never writes it. */
  file: string;
  settings: Pick<SettingsStore, "getAdvocateGuess" | "setAdvocateGuess">;
  changed: (view: AdvocateGuessView) => void;
};

/**
 * The Advocate's guess switch and the marks it shows (docs/card-authoring.md, "The advocate's
 * mark"). The program that guesses reads the same saved switch, so turning it off stops the
 * guessing too. While it is off the app watches nothing and reads no file.
 */
export class AdvocateGuess {
  private watcher: FolderWatcher | undefined;
  private marks: AdvocateMark[] = [];
  private disposed = false;
  /** Reads end out of order; only the newest may stand. */
  private reads = 0;

  constructor(private readonly deps: AdvocateGuessDeps) {}

  async view(): Promise<AdvocateGuessView> {
    if (this.on()) {
      await this.follow();
      await this.refresh();
    }
    return this.now();
  }

  async set(on: boolean): Promise<AdvocateGuessView> {
    this.deps.settings.setAdvocateGuess(on);
    if (on) {
      await this.follow();
      await this.read();
    } else {
      this.reads += 1;
      this.marks = [];
      this.unfollow();
    }
    const view = this.now();
    this.deps.changed(view);
    return view;
  }

  /** Watches from the start when the switch was left on. */
  start(): void {
    if (this.on()) void this.view();
  }

  dispose(): void {
    this.disposed = true;
    this.unfollow();
  }

  private on(): boolean {
    return this.deps.settings.getAdvocateGuess();
  }

  private now(): AdvocateGuessView {
    return this.on() ? { on: true, marks: this.marks } : { on: false, marks: [] };
  }

  private async follow(): Promise<void> {
    if (this.watcher || this.disposed) return;
    const folder = dirname(this.deps.file);
    try {
      // The folder is watched, not the file, since each write replaces the file by a rename.
      await mkdir(folder, { recursive: true });
      // The switch, the app or another read may have moved on while the folder was made.
      if (this.watcher || this.disposed || !this.on()) return;
      const watcher = watchFolder(folder, { persistent: false }, (_event, name) => {
        if (name !== null && name !== basename(this.deps.file)) return;
        void this.refresh();
      });
      this.watcher = watcher;
      watcher.on("error", () => {
        if (this.watcher === watcher) this.unfollow();
      });
    } catch {
      // Unwatched, a mark still arrives at the next read, which tries the watch again.
    }
  }

  private unfollow(): void {
    this.watcher?.close();
    this.watcher = undefined;
  }

  /**
   * Any read that finds new marks tells every window: one window's own read can land before the
   * folder's watch speaks, which then finds nothing new to tell the others.
   */
  private async refresh(): Promise<void> {
    const before = JSON.stringify(this.marks);
    await this.read();
    if (this.disposed || !this.on() || JSON.stringify(this.marks) === before) return;
    this.deps.changed(this.now());
  }

  private async read(): Promise<void> {
    this.reads += 1;
    const mine = this.reads;
    const marks = await marksIn(this.deps.file);
    if (mine === this.reads) this.marks = marks;
  }
}

async function marksIn(file: string): Promise<AdvocateMark[]> {
  try {
    if ((await stat(file)).size > ADVOCATE_MARKS_MAX_BYTES) return [];
    return advocateMarksIn(await readFile(file, "utf8"));
  } catch {
    return [];
  }
}

/** The switch's channels, for the fork's own spread (`dispatcher/forkChannels.ts`). */
export function advocateGuessChannels(services: {
  advocateGuess: Pick<AdvocateGuess, "view" | "set">;
}) {
  return {
    "inf:settings:advocate-guess:get": () => services.advocateGuess.view(),
    "inf:settings:advocate-guess:set": (on: boolean) => services.advocateGuess.set(on),
  };
}
