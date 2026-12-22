import { FORK_STARS, forkFeatureList } from "@shared/forkFeatures";
import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import type { CoreServices } from "../coreServices";

type ForkStarHandlers = {
  [C in Extract<CoreInvokeChannel, "inf:fork:features" | "inf:fork:star">]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/**
 * The fork's Settings → Features stars (FORK.md), for every window and phone:
 * the list says which features are starred, and a star set anywhere is saved
 * once, on the first mate's computer.
 */
export function forkStarHandlers(
  services: Pick<CoreServices, "settings" | "personal">,
): ForkStarHandlers {
  const { personal, settings } = services;
  const stars = (): string[] => {
    const { value } = personal.storeRequest({ op: "get", ...FORK_STARS });
    if (Array.isArray(value)) return value.filter((name) => typeof name === "string");
    // Stars an earlier build kept in the look's own settings row move here once.
    const earlier = settings.takeForkFeatureStars();
    if (earlier.length > 0) personal.storeRequest({ op: "set", ...FORK_STARS, value: earlier });
    return earlier;
  };
  const list = () => forkFeatureList(undefined, stars());
  return {
    "inf:fork:features": list,
    "inf:fork:star": (name, starred) => {
      const others = stars().filter((one) => one !== name);
      const value = starred ? [...others, name] : others;
      if (value.length > 0) personal.storeRequest({ op: "set", ...FORK_STARS, value });
      else personal.storeRequest({ op: "delete", ...FORK_STARS });
      return list();
    },
  };
}
