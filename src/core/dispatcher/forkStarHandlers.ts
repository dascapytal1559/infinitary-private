import { forkFeatureList } from "@shared/forkFeatures";
import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import type { Appearance } from "@shared/preferences";
import type { CoreServices } from "../coreServices";

type ForkStarHandlers = {
  [C in Extract<CoreInvokeChannel, "inf:fork:features" | "inf:fork:star">]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/**
 * The fork's Settings → Features for a phone (FORK.md): the list says which
 * features the look stars, so the phone shows the computer's stars, and a
 * star the phone sets goes through `setLook`, the look's own dispatched write,
 * so every window hears it as it hears a star set in its own Settings.
 */
export function forkStarHandlers(
  services: Pick<CoreServices, "settings">,
  setLook: (look: Appearance) => Promise<Appearance>,
): ForkStarHandlers {
  const list = () =>
    forkFeatureList(undefined, services.settings.getAppearance().starredForkFeatures ?? []);
  return {
    "inf:fork:features": list,
    "inf:fork:star": async (name, starred) => {
      const look = services.settings.getAppearance();
      const others = (look.starredForkFeatures ?? []).filter((one) => one !== name);
      await setLook({ ...look, starredForkFeatures: starred ? [...others, name] : others });
      return list();
    },
  };
}
