import type * as OpenFiles from "../../src/core/placed/openFiles";
import type * as ResourceReadTimeout from "../../src/shared/resourceReadTimeout";
import { unitLoadClock, waitCap } from "./budgets";

/**
 * The limits on the app's `lsof` and `ps` readings, lengthened while the run's
 * load clock is on, for the `vi.mock` of a test file that judges what the
 * readings say rather than how soon they answer. A crew's programs run at
 * background priority, so a busy Mac can answer past the app's limits, and the
 * app treats a cut reading as an empty one.
 *
 * ```ts
 * vi.mock("./openFiles", async (original) =>
 *   (await import("../../../tests/helpers/readLimitsOnLoadClock")).openFilesOnLoadClock(original),
 * );
 * vi.mock("@shared/resourceReadTimeout", async (original) =>
 *   (await import("../../../tests/helpers/readLimitsOnLoadClock")).readTimeoutOnLoadClock(original),
 * );
 * ```
 */
const onLoadClock = (limit: number) => (unitLoadClock() ? waitCap(limit) : limit);

export async function openFilesOnLoadClock(
  importOriginal: <T>() => Promise<T>,
): Promise<typeof OpenFiles> {
  const real = await importOriginal<typeof OpenFiles>();
  return {
    ...real,
    readLsof: (select, options) =>
      real.readLsof(select, { ...options, timeoutMs: onLoadClock(options.timeoutMs) }),
  };
}

export async function readTimeoutOnLoadClock(
  importOriginal: <T>() => Promise<T>,
): Promise<Record<keyof typeof ResourceReadTimeout, number>> {
  const real = await importOriginal<typeof ResourceReadTimeout>();
  return { RESOURCE_READ_TIMEOUT_MS: onLoadClock(real.RESOURCE_READ_TIMEOUT_MS) };
}
