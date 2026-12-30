import { describe, expect, it, vi } from "vitest";
import { wiredHomeUpdates } from "../../../tests/helpers/homeUpdateWired";
import { asAView } from "../askedFromAView";
import { saveMacUpdateChannel } from "./macUpdates";

// INF-7992's approved plan: a paired view's Update reaches the window beside
// this Mac's first mate as an install, the same one Update there asks.
describe("a paired view's update of this Mac", () => {
  it("asks the window to install as before on a plain Update", async () => {
    const { handlers, installs, openWindow } = wiredHomeUpdates();
    openWindow();
    await handlers["inf:home-update:install"]();
    expect(installs()).toEqual([{ kind: "update", step: "install" }]);
  });
});

// Intent: the approved plan for outside request #679, "the first mate can say a
// newer version may have it", on the Mac it came from: opening the app there
// starts the first mate by a command, and the window beside it does the checking.
describe("what a first mate a command started knows of its own updates", () => {
  it("names the version its window found, with no read of its own", async () => {
    const { updateChecker, openWindow, homeRead } = wiredHomeUpdates();
    expect(updateChecker.known()).toEqual({ channel: "alpha", offered: null });
    openWindow();
    await vi.waitFor(() =>
      expect(updateChecker.known()).toEqual({ channel: "alpha", offered: "0.8.14" }),
    );
    expect(homeRead).not.toHaveBeenCalled();
  });

  it("asks the window again each hour, and never for telling what it knows", async () => {
    const { updateChecker, openWindow, asked, shown, pass } = wiredHomeUpdates();
    openWindow();
    await vi.waitFor(() => expect(updateChecker.known()?.offered).toBe("0.8.14"));
    shown.latestVersion = "0.8.15";
    pass(59);
    expect(updateChecker.known()).toEqual({ channel: "alpha", offered: "0.8.14" });
    expect(asked).toHaveLength(1);
    pass(1);
    await vi.waitFor(() =>
      expect(updateChecker.known()).toEqual({ channel: "alpha", offered: "0.8.15" }),
    );
    expect(asked).toHaveLength(2);
  });

  it("follows a channel changed in the window, dropping the other channel's offer at once", async () => {
    const { updateChecker, openWindow, shown, dataRoot, pass } = wiredHomeUpdates();
    openWindow();
    await vi.waitFor(() => expect(updateChecker.known()?.offered).toBe("0.8.14"));
    // As the window's own Update channel row does: saved to disk, then its checker reads Stable.
    saveMacUpdateChannel(dataRoot, "stable");
    Object.assign(shown, { channel: "stable", latestVersion: "0.8.13" });
    expect(updateChecker.known()).toEqual({ channel: "stable", offered: null });
    pass(1);
    await vi.waitFor(() =>
      expect(updateChecker.known()).toEqual({ channel: "stable", offered: "0.8.13" }),
    );
  });
});

// The person's ask: restart this computer to its latest build from their
// phone. Only their confirmation on a paired device starts it, never an agent.
describe("who may confirm Restart to latest", () => {
  const RUNNING = "a".repeat(40);
  const TARGET = "b".repeat(40);
  const asked = { offer: "offer-1", target: TARGET, running: RUNNING };

  function wired() {
    const started: string[] = [];
    const { handlers, installs, openWindow } = wiredHomeUpdates({
      devices: [{ id: "device-phone", name: "Pocket phone" }],
      toLatest: {
        state: () => ({ running: RUNNING, main: TARGET, ahead: true }),
        underWay: () => started.length > 0,
        offer: async () => ({ offer: null, problem: null }),
        start: (request, from) => {
          started.push(`${request.target} for ${from}`);
          return { started: true, problem: null };
        },
      },
    });
    openWindow();
    return { handlers, installs, started };
  }

  it("starts for a paired device by its name, and asks for no install of a release", async () => {
    const { handlers, installs, started } = wired();
    const answer = await asAView(() => handlers["inf:home-update:restart"](asked), {
      view: "device-phone",
    });
    expect(answer.started).toBe(true);
    expect(started).toEqual([`${TARGET} for Pocket phone`]);
    expect(installs()).toEqual([]);
  });

  it("starts nothing for a request made on this computer, or by a device no longer listed", async () => {
    const { handlers, started } = wired();
    const here = await handlers["inf:home-update:restart"](asked);
    const removed = await asAView(() => handlers["inf:home-update:restart"](asked), {
      view: "device-removed",
    });
    for (const answer of [here, removed])
      expect(answer).toMatchObject({
        started: false,
        problem: "Restart to latest starts only from a paired phone or computer.",
      });
    expect(started).toEqual([]);
  });

  it("offers no restart on a computer whose copy has none", async () => {
    const { handlers, openWindow } = wiredHomeUpdates({
      devices: [{ id: "device-phone", name: "Phone" }],
    });
    openWindow();
    const offered = await handlers["inf:home-update:restart-offer"]();
    expect(offered.offer).toBeNull();
    expect(offered.home.restart).toBeUndefined();
    const answer = await asAView(() => handlers["inf:home-update:restart"](asked), {
      view: "device-phone",
    });
    expect(answer.started).toBe(false);
  });
});
