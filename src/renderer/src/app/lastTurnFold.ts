import { useSyncExternalStore } from "react";
import { LAST_TURN_ROUND } from "./promptGeometry";

/**
 * Whether the newest exchange above the input is folded to one line each, and
 * how tall it stands unfolded (docs/composer.md "The last turn", "Minimize").
 * The choice is this window's, kept in `localStorage` across messages and
 * restarts; the height is what the newest round measured, which Home's
 * lane reads to give the stage its room.
 */

const KEY = "infinitary.lastTurnMinimized";

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

let minimized = storage()?.getItem(KEY) === "1";
let newest = LAST_TURN_ROUND;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isMinimized(): boolean {
  return minimized;
}

export function setMinimized(next: boolean): void {
  if (next === minimized) return;
  minimized = next;
  try {
    storage()?.setItem(KEY, next ? "1" : "0");
  } catch {
    // A window that cannot save keeps the choice until it closes.
  }
  emit();
}

export function toggleMinimized(): void {
  setMinimized(!minimized);
}

/** The newest round's height as it stands unfolded, told by the round that measured it. */
export function setNewestHeight(height: number): void {
  if (height === newest) return;
  newest = height;
  emit();
}

export function useMinimized(): boolean {
  return useSyncExternalStore(subscribe, isMinimized, isMinimized);
}

export function useNewestHeight(): number {
  return useSyncExternalStore(
    subscribe,
    () => newest,
    () => newest,
  );
}

function subscribeResize(listener: () => void): () => void {
  window.addEventListener("resize", listener);
  return () => window.removeEventListener("resize", listener);
}

/** The window's height, which bounds how tall the exchange may stand. */
export function useWindowHeight(): number {
  return useSyncExternalStore(
    subscribeResize,
    () => window.innerHeight,
    () => 800,
  );
}
