import type { HomeLinkState } from "@core/devices/homeLink";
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

/** A window joined to a stand-in other Mac whose link reads `state` and answers with `invoke`. */
function viewOf(state: () => HomeLinkState, invoke: (...args: never[]) => unknown): ViewBackend {
  const view = new ViewBackend({
    joined: new JoinedHome(scratchDir("view-rule-start-")),
    record: {
      version: 1,
      grant: {
        at: "127.0.0.1:1",
        homeKey: "unused",
        deviceId: "view",
        kind: "view",
        key: "unused",
        cert: "unused",
      },
      name: null,
      joinedAt: 1,
    },
    broadcast: () => {},
    notifications: { supported: () => false, focused: () => true, show: () => {} },
    onThisMac: () => {},
    onRemoved: () => {},
    updates: {
      getStatus: notUsed("getStatus"),
      checkNow: notUsed("checkNow"),
      setChannel: notUsed("setChannel"),
      openReleasePage: notUsed("openReleasePage"),
      install: notUsed("install"),
      later: notUsed("later"),
    },
    link: () => ({
      start: () => {},
      state,
      invoke: invoke as never,
      leave: async () => true,
      close: () => {},
    }),
  });
  views.push(view);
  return view;
}

// A rule that starts a task (`automation-starts-a-task`): an older home's request schema would
// refuse the field as malformed, so the window says to update that home and sends nothing.
it("says to update an older home before saving a rule that starts a task", async () => {
  let changes: HomeLinkState["homeChanges"] = ["automation-several-times"];
  const invoke = vi.fn(async () => ({ answered: true }));
  const view = viewOf(
    () => ({
      contact: "in-reach",
      access: "full",
      homeVersion: PROTOCOL_VERSION,
      homeChanges: changes,
      name: null,
      takesWork: null,
      onHomeMac: null,
      heardAt: null,
      removed: false,
    }),
    invoke,
  );
  const save = {
    name: "Order alerts",
    spec: { kind: "event", integration: "inbox", event: "event_arrived" },
    prompt: "Find the cause.",
    projectId: "proj-orders",
    startTask: {},
  };
  await expect(view.dispatch("inf:automation:save", [save] as never)).rejects.toThrow(
    "Update Infinitary on the computer where your first mate lives before having an automation start a task.",
  );
  expect(invoke).not.toHaveBeenCalled();
  changes = ["automation-several-times", "automation-starts-a-task"];
  await view.dispatch("inf:automation:save", [save] as never);
  expect(invoke).toHaveBeenCalledExactlyOnceWith("inf:automation:save", [save]);
});
