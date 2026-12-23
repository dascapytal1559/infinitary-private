import type * as UtilityQos from "../../src/core/utilityQos";

/**
 * `src/core/utilityQos.ts` with the real clamp, for the `vi.mock` of a test
 * file that checks a program starts below the UI on a Mac. Each command the
 * clamp wraps also carries `CLAMPED_ENV=utility` in its own environment, so
 * a test tells a clamped program apart even where the test run itself is
 * held at utility, as every crewmate's run is, and no priority shows it:
 *
 * ```ts
 * vi.mock("../utilityQos", async (importOriginal) =>
 *   (await import("../../../tests/helpers/markedQos")).markedQos(importOriginal),
 * );
 * ```
 */
export async function markedQos(importOriginal: <T>() => Promise<T>): Promise<typeof UtilityQos> {
  const real = await importOriginal<typeof UtilityQos>();
  return {
    ...real,
    atUtilityQos: (file, args) => {
      const clamped = real.atUtilityQos(file, args);
      return {
        file: "/usr/bin/env",
        args: [`${CLAMPED_ENV}=utility`, clamped.file, ...clamped.args],
      };
    },
  };
}

export const CLAMPED_ENV = "INFINITARY_TEST_CLAMPED";

/** macOS's base priority for utility QoS (xnu's BASEPRI_UTILITY). */
export const UTILITY_PRIORITY = 20;

/**
 * A shell that asks for an app's priority (`taskpolicy -a`) and prints the
 * priority it got. `ps` reads the scheduler's current priority, which sinks
 * below its base under load (INF-723), so the clamp is read as the ceiling it
 * is: below it the shell stays at utility's or under, and elsewhere it rises
 * past utility wherever the run itself can. It reads itself while it waits,
 * having spent next to no CPU to sink by.
 */
export const RISE = "/usr/sbin/taskpolicy -a /bin/sh -c 'ps -o pri= -p $$; :'";

/** A shell line printing the clamp's mark, then `|` and the priority `RISE` got. */
export const CLAMP_PROBE = `printf "%s|" "$${CLAMPED_ENV}"; ${RISE}`;

/**
 * What `CLAMP_PROBE` printed, read from the end of its output, since a surface
 * may print its own words before it: the clamp's mark, empty when unclamped,
 * and the priority it rose to.
 */
export function probed(output: string): { clamp: string; risesTo: number } {
  const [, clamp = "", priority = ""] = /(\S*)\|\s*(\d+)\s*$/.exec(output) ?? [];
  return { clamp, risesTo: Number(priority) };
}
