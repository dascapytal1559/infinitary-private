import * as m from "@shared/i18n/messages.generated";
import type { UpdateStatus } from "@shared/update";
import { afterEach, expect, it, vi } from "vitest";
import {
  channelLocked,
  checkForUpdates,
  installOfferedUpdate,
  useUpdateState,
} from "./updateState";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const OFFERED: UpdateStatus = {
  currentVersion: "0.1.30",
  channel: "stable",
  latestVersion: "0.1.31",
  updateAvailable: true,
  releaseUrl: null,
  upgradeCommand: "",
  install: { asksPassword: false, restarts: true },
};

// INF-8412 review, the captain's choice: a Windows or Linux copy reports no
// phase and refuses a channel change for its whole install, so the Update
// channel row locks while this window's install runs. A Mac copy that only
// downloads still takes a change, which stops the download.
it("locks the channel row while this window installs on a copy that reports no phase", async () => {
  let finish!: () => void;
  vi.stubGlobal("window", {
    infinitary: {
      update: {
        install: () =>
          new Promise<{ ok: true }>((resolve) => {
            finish = () => resolve({ ok: true });
          }),
        status: async () => OFFERED,
      },
    },
  });
  useUpdateState.setState({ status: OFFERED });
  expect(channelLocked(useUpdateState.getState())).toBe(false);
  const installing = installOfferedUpdate();
  expect(channelLocked(useUpdateState.getState())).toBe(true);
  expect(
    channelLocked({ ...useUpdateState.getState(), status: { ...OFFERED, phase: "downloading" } }),
  ).toBe(false);
  finish();
  await installing;
  expect(channelLocked(useUpdateState.getState())).toBe(false);
});

// The captain's ask for the fork, "Build only when I press Check for updates": the
// build that press starts goes on after the press is answered, so the window reads it
// again every second, and its progress moves, until it ends.
it("reads a check that says how far it has come again each second until it ends", async () => {
  vi.useFakeTimers();
  const building = (percent: number): UpdateStatus => ({
    ...OFFERED,
    latestVersion: null,
    updateAvailable: false,
    install: undefined,
    phase: "checking",
    notice: m.updateForkBuildInstalling({ commit: "5d6e7f8", branch: "main" }),
    percent,
  });
  const readings = [building(25), building(50), OFFERED];
  const status = vi.fn(async () => readings.shift() ?? OFFERED);
  vi.stubGlobal("window", { infinitary: { update: { check: async () => building(0), status } } });

  await checkForUpdates();
  expect(useUpdateState.getState().status?.percent).toBe(0);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(useUpdateState.getState().status?.percent).toBe(25);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(useUpdateState.getState().status?.percent).toBe(50);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(useUpdateState.getState().status).toEqual(OFFERED);

  await vi.advanceTimersByTimeAsync(5_000);
  expect(status).toHaveBeenCalledTimes(3);
});
