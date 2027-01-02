import { type DeviceView, deviceViewSchema } from "@shared/devices";
import { expect, it } from "vitest";
import { z } from "zod";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { home } from "../../../tests/helpers/connectionHome";
import type { CoreDispatch } from "../dispatcher";

// A name the person chooses (docs/devices.md, "A name the person chooses";
// `device-saved-names`): a view from before reads a device strictly, so it is
// never answered or pushed the device's own name beside the chosen one and
// shows the chosen name alone; a view naming the change reads both. So it is
// with a computer's picture (`computer-pictures`).
it("leaves a renamed device's own name and a computer's picture out of the list for a view without the change", async () => {
  const mini: DeviceView = {
    id: "mini",
    kind: "work",
    name: "Build box",
    ownName: "Mac mini",
    picture: "a".repeat(64),
    pairedAt: 1_000,
    inReach: true,
  };
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:devices:list") return [mini];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const older = await connectClient(grant, { changes: [] });
  const current = await connectClient(grant, {
    changes: ["device-saved-names", "computer-pictures"],
  });
  const olderList = z.array(deviceViewSchema.omit({ ownName: true, picture: true }));
  const { ownName: _ownName, picture: _picture, ...without } = mini;
  expect(olderList.parse(await older.invoke("inf:devices:list", []))).toEqual([without]);
  expect(await current.invoke("inf:devices:list", [])).toEqual([mini]);
  at.events.emit("inf:devices", [mini]);
  const pushed = await older.push((push) => push.channel === "inf:devices");
  expect(olderList.parse(pushed.payload)).toEqual([without]);
  expect((await current.push((push) => push.channel === "inf:devices")).payload).toEqual([mini]);
  await older.close();
  await current.close();
});
