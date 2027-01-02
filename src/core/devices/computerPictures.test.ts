import { X509Certificate } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import { parsePairingLink } from "@shared/devices";
import { afterEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { ComputerPictures } from "./computerPictures";
import { createKeyIdentity } from "./identity";
import { DevicePairing } from "./pairing";
import { PairingPictures } from "./pairingPictures";

/**
 * A picture chosen for a computer, kept like a project's icon: a PNG named by
 * its content hash, saved in `pictures.json` beside the device list, set and
 * cleared by the first mate (docs/crew-orbits.md, "A computer's picture").
 */

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const DRAWN = Buffer.from("drawn to a square");

const made: DevicePairing[] = [];
afterEach(() => {
  for (const pairing of made.splice(0)) pairing.dispose();
});

function pairingIn(dir: string) {
  const problems: string[] = [];
  const devices = new DevicePairing({
    dir,
    onProblem: (text) => problems.push(text),
    interfaces: () => ({}),
    ownUid: 501,
  });
  made.push(devices);
  const pictures = new ComputerPictures({
    devices,
    probe: async () => ({ ok: true, width: 256, height: 256, durationMs: 0, png: DRAWN }),
  });
  return { devices, pictures, problems };
}

function joinDevice(pairing: DevicePairing, name: string, kind: "work" | "view" = "work"): string {
  const key = createKeyIdentity("Firstmate device");
  const outcome = pairing.claim(
    {
      code: parsePairingLink(pairing.invite({ kind }).link).code,
      kind,
      name,
      user: { name: "builder", uid: 502 },
    },
    {
      headers: {},
      socket: {
        remoteAddress: "192.168.1.30",
        getPeerX509Certificate: () => new X509Certificate(key.cert),
      },
    } as unknown as IncomingMessage,
  );
  if (!outcome.ok) throw new Error(outcome.reason);
  const id = pairing.list().find((device) => device.name === name)?.id;
  if (!id) throw new Error(`${name} did not join`);
  return id;
}

function home() {
  const root = scratchDir("computer-pictures-");
  const photo = join(root, "photo.png");
  writeFileSync(photo, PNG);
  const dir = join(root, "devices");
  return { root, photo, dir, saved: join(dir, "pictures.json"), ...pairingIn(dir) };
}

describe("a computer's picture", () => {
  it("shows on its row by content hash, stays through a restart, and goes once cleared", async () => {
    const { devices, pictures, photo, dir } = home();
    const id = joinDevice(devices, "Mac mini");
    const row = (from: DevicePairing) => from.list().find((device) => device.id === id);
    let heard = 0;
    devices.subscribe(() => {
      heard += 1;
    });

    expect(await pictures.set(id, photo)).toEqual({ id, name: "Mac mini", cleared: false });

    expect(heard).toBe(1);
    const again = pairingIn(dir);
    const hash = row(again.devices)?.picture ?? "";
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row(devices)?.picture).toBe(hash);
    expect(again.devices.pictures.read(hash)).toEqual({ png: DRAWN.toString("base64") });

    await again.pictures.set(id, null);
    expect(row(again.devices)).not.toHaveProperty("picture");
    expect(again.devices.pictures.read(hash)).toBeNull();
  });

  it("refuses the first mate's own computer, one that runs no work, and a file that is no picture", async () => {
    const { devices, pictures, photo, root, saved } = home();
    const mini = joinDevice(devices, "Mac mini");
    const viewer = joinDevice(devices, "MacBook Air", "view");
    const words = join(root, "words.txt");
    writeFileSync(words, "not a picture");
    await expect(pictures.set("this", photo)).rejects.toThrow(/shows no picture/);
    await expect(pictures.set(viewer, photo)).rejects.toThrow(/No computer that runs work/);
    await expect(pictures.set(mini, words)).rejects.toThrow(/is a PNG, JPEG, WebP or SVG picture/);
    await expect(pictures.set(mini, join(root, "gone.png"))).rejects.toThrow(
      /No picture of at most/,
    );
    expect(existsSync(saved)).toBe(false);
  });

  it("never writes over a file it cannot read", async () => {
    const { devices, photo, dir, saved } = home();
    const id = joinDevice(devices, "Mac mini");
    writeFileSync(saved, "{ not json");
    const reopened = pairingIn(dir);
    expect(reopened.problems.some((text) => text.includes("pictures saved"))).toBe(true);
    await expect(reopened.pictures.set(id, photo)).rejects.toThrow(/cannot be read/);
    expect(readFileSync(saved, "utf8")).toBe("{ not json");
  });

  it("goes with a computer that becomes the home, and comes back when the move does not finish", () => {
    const dir = scratchDir("computer-pictures-");
    const picture = { hash: "a".repeat(64), png: "AAAA" };
    const pictures = new PairingPictures(
      dir,
      (file, value) => writeFileSync(join(dir, file), JSON.stringify(value)),
      () => undefined,
    );
    pictures.set("mini", picture);
    pictures.handOver("mini", "old-home");
    const atMini = new PairingPictures(
      dir,
      () => undefined,
      () => undefined,
    );
    expect(atMini.hashOf("mini")).toBe(picture.hash);
    atMini.handOver("old-home", "mini");
    expect(atMini.hashOf("mini"), "the home going back keeps the mini's picture").toBe(
      picture.hash,
    );
    pictures.takeBack("old-home");
    expect(pictures.hashOf("mini")).toBe(picture.hash);
    expect(pictures.hashOf("old-home")).toBeUndefined();
  });
});
