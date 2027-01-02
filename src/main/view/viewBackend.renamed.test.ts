import { CONTRACT_CHANGES } from "@core/connection/contractChanges";
import type { HomeLinkOptions, HomeLinkState } from "@core/devices/homeLink";
import { JoinedHome } from "@core/devices/joinedHome";
import type { UpdateChecker } from "@core/update/updateChecker";
import { PROTOCOL_VERSION } from "@shared/ipc";
import { afterEach, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { ViewBackend } from "./viewBackend";

const views: ViewBackend[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.dispose();
});

const notUsed = (action: keyof UpdateChecker) => () => {
  throw new Error(`The update checker's ${action} is not used by this test.`);
};

const unusedUpdates: UpdateChecker = {
  getStatus: notUsed("getStatus"),
  checkNow: notUsed("checkNow"),
  setChannel: notUsed("setChannel"),
  openReleasePage: notUsed("openReleasePage"),
  install: notUsed("install"),
  later: notUsed("later"),
};

// The captain's screenshot: a window on another computer still named the first mate's computer
// by its own name after they renamed it, since that window learns the name at a welcome. A
// rename there changes its device list, so the window reads the name again then.
it("names the first mate's computer by the name chosen for it there, once its list changes", async () => {
  let link: HomeLinkOptions | undefined;
  let chosen: string | undefined;
  const invoke = vi.fn(async (channel: string) =>
    channel === "inf:devices:own-name" ? { name: "Mac mini", ...(chosen ? { chosen } : {}) } : null,
  );
  const state: HomeLinkState = {
    contact: "in-reach",
    access: "full",
    homeVersion: PROTOCOL_VERSION,
    homeChanges: [...CONTRACT_CHANGES.names],
    name: "Mac mini",
    takesWork: null,
    onHomeMac: null,
    heardAt: null,
    removed: false,
  };
  const joined = new JoinedHome(scratchDir("view-renamed-"));
  const record = joined.join(
    {
      at: "127.0.0.1:1",
      homeKey: "unused",
      deviceId: "view",
      kind: "view",
      key: "unused",
      cert: "unused",
    },
    1,
    "Mac mini",
  );
  const told: string[] = [];
  const view = new ViewBackend({
    joined,
    record,
    broadcast: () => {},
    notifications: { supported: () => false, focused: () => true, show: () => {} },
    onThisMac: (mac) => {
      if (mac.role === "view") told.push(mac.name);
    },
    onRemoved: () => {},
    updates: unusedUpdates,
    link: (options) => {
      link = options;
      return {
        start: () => {},
        state: () => state,
        invoke: invoke as never,
        leave: async () => true,
        close: () => {},
      };
    },
  });
  views.push(view);
  const named = () => (view.thisMac() as { name: string }).name;
  link?.onPush?.("inf:devices", [], false);
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("inf:devices:own-name", []));
  expect(named(), "no name is chosen yet").toBe("Mac mini");

  chosen = "Studio";
  link?.onPush?.("inf:devices", [], false);
  await vi.waitFor(() => expect(named()).toBe("Studio"));
  expect(told.at(-1), "the window is told the new name").toBe("Studio");
});
