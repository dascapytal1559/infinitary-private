import type { AppFollowReport } from "@shared/appFollow";
import {
  HOME_RESTART,
  HOME_RESTART_OFFER,
  HOME_RESTART_START,
  HOME_UPDATE,
  HOME_UPDATE_CHANNEL,
  HOME_UPDATE_CHECK,
  HOME_UPDATE_INSTALL,
  HOME_UPDATE_LATER,
  HOME_UPDATE_STATUS,
} from "@shared/homeUpdate";
import { expect, it } from "vitest";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { home } from "../../../tests/helpers/connectionHome";

const FOLLOWS = "inf:devices:app-follow";
const CANNOT: AppFollowReport = { version: "0.9.0", step: "cannot", reason: "package-manager" };

// The home's own update across a version split (docs/view.md, "Updating the first mate's
// computer"): the read-only gate lets a view's update requests through (`READ_ONLY_ASKS`).
// INF-4012 direction 1, the captain's "1 and 2 together": a phone or a Mac reading only across a
// version split, on an older or a newer major than the home's, still reads the home's update
// and presses Update or Update later, and nothing else rides those names. INF-14651's plan, from
// the captain's "doesn't even allow manual checking for update": it may check the home's release
// source too, but never change the home's channel while it only reads.
it("lets a view reading only read, start and put off the home's update", async () => {
  const at = await home({ protocolVersion: "3.2.0", viewFloor: 3 });
  const viewGrant = await at.join("view");
  const phone = await connectClient(viewGrant, {
    protocolVersion: "4.0.0",
    viewFloor: 4,
    system: { system: "ios" },
  });
  const mac = await connectClient(viewGrant, { protocolVersion: "2.9.0", viewFloor: 2 });
  expect([phone, mac].map((device) => device.welcome.access)).toEqual(["read", "read"]);
  expect(phone.welcome.changes).toContain(HOME_UPDATE);
  for (const device of [phone, mac]) {
    // The core's stand-in refuses everything it is asked, so reaching it is the proof.
    for (const channel of [
      HOME_UPDATE_STATUS,
      HOME_UPDATE_INSTALL,
      HOME_UPDATE_LATER,
      HOME_UPDATE_CHECK,
    ] as const)
      await expect(device.invoke(channel, [])).rejects.toThrow("malformed request");
    await expect(device.invoke(HOME_UPDATE_CHANNEL, ["stable"])).rejects.toThrow(
      "only reads from a home on 3.2.0 until it is updated",
    );
    for (const channel of [HOME_UPDATE_INSTALL, HOME_UPDATE_LATER, HOME_UPDATE_CHECK] as const)
      await expect(device.invoke(channel, ["0.7.2-alpha.590"])).rejects.toThrow(
        "only reads from a home on 3.2.0 until it is updated",
      );
    // An older app that cannot catch up by itself says so across the split, which its own
    // update row in INF-14651's plan shows; nothing else rides that name.
    await expect(device.invoke(FOLLOWS, [CANNOT])).rejects.toThrow("malformed request");
    await expect(device.invoke(FOLLOWS, ["cannot"])).rejects.toThrow(
      "only reads from a home on 3.2.0 until it is updated",
    );
    // The window's own update request stays the home's, never a view's.
    await expect(device.invoke("inf:update:install", [])).rejects.toThrow();
  }
  const update = [
    HOME_UPDATE_STATUS,
    HOME_UPDATE_INSTALL,
    HOME_UPDATE_LATER,
    HOME_UPDATE_CHECK,
    FOLLOWS,
  ];
  expect(at.asked.map((ask) => ask.channel)).toEqual([...update, ...update]);
});

// The person's ask: bring their computer up to its latest build before they
// reach the desk, from a phone that may be a release ahead of it or behind.
it("lets a view reading only confirm Restart to latest, in its own words alone", async () => {
  const at = await home({ protocolVersion: "3.2.0", viewFloor: 3 });
  const phone = await connectClient(await at.join("view"), {
    protocolVersion: "4.0.0",
    viewFloor: 4,
    system: { system: "ios" },
  });
  expect(phone.welcome.access).toBe("read");
  expect(phone.welcome.changes).toContain(HOME_RESTART);
  const confirmed = { offer: "offer-1", target: "b".repeat(40), running: "a".repeat(40) };
  // The core's stand-in refuses everything it is asked, so reaching it is the proof.
  await expect(phone.invoke(HOME_RESTART_OFFER, [])).rejects.toThrow("malformed request");
  await expect(phone.invoke(HOME_RESTART_START, [confirmed])).rejects.toThrow("malformed request");
  const onlyReads = "only reads from a home on 3.2.0 until it is updated";
  for (const args of [
    [],
    [{ build: true }],
    [{ ...confirmed, build: true }],
    [{ offer: "offer-1" }],
  ])
    await expect(phone.invoke(HOME_RESTART_START, args)).rejects.toThrow(onlyReads);
  await expect(phone.invoke(HOME_RESTART_OFFER, [{ build: true }])).rejects.toThrow(onlyReads);
  expect(at.asked.map((ask) => ask.channel)).toEqual([HOME_RESTART_OFFER, HOME_RESTART_START]);
});
