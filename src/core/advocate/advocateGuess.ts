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
  /** How long a watch that could not start or ended with an error waits to be tried again; a test shortens it. */
  watchRetryMs?: number;
};

const WATCH_RETRY_MS = 10_000;

/**
 * The Advocate's guess switch and the marks it shows (docs/card-authoring.md, "The advocate's
 * mark"). The program that guesses reads the same saved switch, so turning it off stops the
 * guessing too. While it is off the app watches nothing and reads no file.
 */
export class AdvocateGuess {
  private watcher: FolderWatcher | undefined;
  private retry: NodeJS.Timeout | undefined;
  private marks: AdvocateMark[] = [];
  private disposed = false;
  /** Reads end out of order; only the newest may stand, and each earlier one waits for it. */
  private newest: Promise<AdvocateMark[]> = Promise.resolve([]);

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
      this.newest = Promise.resolve([]);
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
        if (this.watcher !== watcher) return;
        this.unfollow();
        this.followAgain();
      });
    } catch {
      this.followAgain();
    }
  }

  /** Tries the watch again on a timer, then reads, since the file may have changed while nothing watched it. */
  private followAgain(): void {
    clearTimeout(this.retry);
    if (this.disposed || !this.on()) return;
    this.retry = setTimeout(() => {
      this.retry = undefined;
      void this.follow().then(() => this.refresh());
    }, this.deps.watchRetryMs ?? WATCH_RETRY_MS);
    this.retry.unref();
  }

  private unfollow(): void {
    clearTimeout(this.retry);
    this.retry = undefined;
    this.watcher?.close();
    this.watcher = undefined;
  }

  /**
   * Any read that finds new marks tells every window: one window's own read can land before the
   * folder's watch speaks, which then finds nothing new to tell the others.
   */
  private async refresh(): Promise<void> {
    const changed = await this.read();
    if (this.disposed || !this.on() || !changed) return;
    this.deps.changed(this.now());
  }

  /** Whether this read is the one that brought new marks: of reads that overlap, one says so. */
  private async read(): Promise<boolean> {
    let reading = marksIn(this.deps.file);
    this.newest = reading;
    let marks = await reading;
    while (reading !== this.newest) {
      reading = this.newest;
      marks = await reading;
    }
    if (JSON.stringify(marks) === JSON.stringify(this.marks)) return false;
    this.marks = marks;
    return true;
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
