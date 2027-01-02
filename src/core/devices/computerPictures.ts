import { resolve } from "node:path";
import type { MediaProbe } from "../pi/cardImages";
import { drawIconPicture, largestPicture, pictureFile } from "../workspace/iconPicture";
import type { DevicePairing } from "./pairing";

/** Setting a computer's picture (docs/crew-orbits.md, "A computer's picture"), which pairing keeps. */
export class ComputerPictures {
  constructor(
    private readonly options: {
      devices: Pick<DevicePairing, "picturedName" | "setPicture">;
      probe: MediaProbe | undefined;
    },
  ) {}

  /** `path` names a picture on the first mate's computer; null clears the one it has. */
  async set(
    deviceId: string,
    path: string | null,
  ): Promise<{ id: string; name: string; cleared: boolean }> {
    const { devices, probe } = this.options;
    const answer = { id: deviceId, name: devices.picturedName(deviceId), cleared: path === null };
    if (path === null) {
      devices.setPicture(deviceId, null);
      return answer;
    }
    const bytes = await pictureFile([resolve(path)]);
    if (!bytes)
      throw new Error(
        `No picture of at most ${largestPicture()} at ${path}. Give its whole path on the first mate's computer.`,
      );
    const { hash, png } = await drawIconPicture(bytes, probe, "picture");
    devices.setPicture(deviceId, { hash, png: png.toString("base64") });
    return answer;
  }
}
