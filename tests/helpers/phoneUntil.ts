import type { Core } from "@core/index";
import { budgetTimer } from "./budgets";

/** Resolves once the predicate holds, read again after each core event. */
export type Until = (predicate: () => boolean) => Promise<void>;

/** The test home's wait for a phone action's Mac state; it fails after 30 s. */
export function phoneUntil(core: Core): Until {
  return async (predicate) => {
    if (predicate()) return;
    await new Promise<void>((resolve, reject) => {
      const off = core.events.subscribe(() => {
        if (predicate()) {
          timer?.cancel();
          off();
          resolve();
        }
      });
      const timer = budgetTimer(() => {
        off();
        reject(new Error("The phone action did not reach its promised Mac state"));
      }, 30_000);
    });
  };
}
