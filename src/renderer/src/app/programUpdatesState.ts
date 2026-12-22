import {
  type ProgramId,
  type ProgramRow,
  type ProgramUpdateRequest,
  type ProgramUpdatesView,
  programUpdatesRunning,
} from "@shared/programUpdates";
import { useEffect } from "react";
import { create } from "zustand";

type State = {
  /** Null until the first read answers, and on a first mate's computer without the change. */
  view: ProgramUpdatesView | null;
  noticeOpen: boolean;
  /** What the last Update press answered when it could not be asked. */
  problem: string | null;
};

export const useProgramUpdates = create<State>(() => ({
  view: null,
  noticeOpen: false,
  problem: null,
}));

/** `program` on the first mate's own computer, the one the view lists with a null `deviceId`. */
export function useHomeProgram(program: ProgramId): ProgramRow | undefined {
  return useProgramUpdates((state) =>
    state.view?.computers
      .find((computer) => computer.deviceId === null)
      ?.programs.find((row) => row.program === program),
  );
}

export function setProgramNoticeOpen(next: boolean | ((open: boolean) => boolean)): void {
  useProgramUpdates.setState((state) => ({
    noticeOpen: typeof next === "function" ? next(state.noticeOpen) : next,
  }));
}

let reading = 0;

export async function refreshProgramUpdates(): Promise<void> {
  const own = ++reading;
  try {
    const view = await window.infinitary.update.programs.status();
    if (own === reading) useProgramUpdates.setState({ view });
  } catch {
    // A first mate's computer from before program updates answers no such request: nothing shows.
  }
}

export async function updatePrograms(request: ProgramUpdateRequest): Promise<void> {
  reading++;
  try {
    const view = await window.infinitary.update.programs.update(request);
    useProgramUpdates.setState({ view, problem: null });
  } catch (caught) {
    useProgramUpdates.setState({
      problem: caught instanceof Error ? caught.message : String(caught),
    });
  }
}

/** Every update offered now, on every computer that can take it. */
export function everyOfferedUpdate(view: ProgramUpdatesView): ProgramUpdateRequest | null {
  const computers = view.computers
    .filter((computer) => !computer.needsInfinitary && computer.programs.some((row) => row.offered))
    .map((computer) => ({ deviceId: computer.deviceId }));
  return computers.length > 0 ? { computers } : null;
}

/** While an update runs, the list is read every second, so its step moves as it does. */
const RUNNING_EVERY_MS = 1000;
/** Otherwise every minute; the first mate's computer reads its facts again at most every five. */
const RESTING_EVERY_MS = 60 * 1000;

/** Keeps the list read while mounted, and again whenever a computer joins or comes back: the top bar's notice, which every window draws. */
export function useProgramUpdatesReading(): void {
  const running = useProgramUpdates((state) =>
    state.view ? programUpdatesRunning(state.view) : false,
  );
  useEffect(() => {
    void refreshProgramUpdates();
    const interval = setInterval(
      () => void refreshProgramUpdates(),
      running ? RUNNING_EVERY_MS : RESTING_EVERY_MS,
    );
    return () => clearInterval(interval);
  }, [running]);
  useEffect(() => {
    let before: string | null = null;
    return window.infinitary.devices.onDevices((devices) => {
      // A computer that joins, comes back in reach or moves to another version of Infinitary has other facts to read.
      const computers = JSON.stringify(
        devices.map((device) => [
          device.id,
          device.inReach,
          device.connectedAt,
          device.workVersion,
        ]),
      );
      if (computers === before) return;
      before = computers;
      void refreshProgramUpdates();
    });
  }, []);
}
