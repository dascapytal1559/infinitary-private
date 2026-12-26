import { LOAD_CLOCK_TICK_MS, tickedLoadClock } from "./loadClock";

/** The beats `beatOnRunningTime` runs, each looked at on every tick of the clock below. */
const beats = new Set<() => void>();

/**
 * The time this worker ran: the load clock's core (`loadClock.ts`) at a whole
 * processor's share, so it follows the wall clock except while the worker is
 * stalled, of which at most two ticks count. One per worker, ticked by a timer
 * of its own and taken before any test can fake the timers.
 */
const running = (() => {
  const clock = tickedLoadClock(performance.now.bind(performance), () => 1);
  setInterval(() => {
    clock.tick();
    for (const due of beats) due();
  }, LOAD_CLOCK_TICK_MS).unref();
  return clock;
})();

/**
 * A heartbeat at either end of a link (`beatEvery` of `ConnectionOptions` and
 * `HomeLinkOptions`) on the time this worker ran, for the tests whose home and
 * devices share one process. A stall of that process - a long garbage
 * collection in a worker that has run hundreds of files - holds both ends and
 * whatever carries their bytes, and on the wall clock the beat that comes as it
 * ends has heard nothing and cuts the other end, though that end had no time
 * to send anything. Here the stall counts at most two ticks, so the other end
 * is heard before the beat judges it, and one that stops still says nothing
 * and is cut. Never the clock's own `timer`: its wall cap ends a stall of 20
 * times `ms`, and the beat then judges at once.
 */
export function beatOnRunningTime(beat: () => void, ms: number): () => void {
  let next = running.now() + ms;
  const due = () => {
    if (running.now() < next) return;
    next = running.now() + ms;
    beat();
  };
  beats.add(due);
  return () => {
    beats.delete(due);
  };
}
