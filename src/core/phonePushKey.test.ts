import { generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { integrationKeys } from "../../tests/helpers/integrationKeys";
import type { ApnsKey, ApnsOutcome, ApnsRequest } from "./apnsClient";
import { normalisedP8, phonePushKeys, UnreadablePhonePushKey } from "./phonePushKey";
import { openInMemoryDatabase } from "./storage/db";
import { SettingsStore } from "./storage/settingsStore";

/**
 * The Apple push key behind direct phone pushes (docs/phone-push.md, "Direct
 * pushes"): the captain's words were that the key is kept where the app
 * keeps its own service keys, added in Settings, never in a plain file, an
 * argument or a log. Secrets is the real controller over disposable custody,
 * the settings the real store, and Apple a stand-in that keeps what it was
 * signed with.
 */

const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
const P8 = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const KEY = { p8: P8, keyId: "ABC123DEFG", teamId: "TEAM123456" };
const REQUEST: ApnsRequest = {
  token: "5f3c8e1a9b2d4c6e8f0a1b3c5d7e9f1a2b4c6d8e0f1a3b5c7d9e1f2a4b6c8d0e",
  environment: "production",
  topic: "capytal.phoneapps.infinitary",
  pushType: "alert",
  body: '{"aps":{}}',
  expiration: 1_797_000_000,
};

const stops: (() => void)[] = [];
afterEach(() => {
  while (stops.length) stops.pop()?.();
});

function setup() {
  const secrets = integrationKeys();
  const db = openInMemoryDatabase();
  const settings = new SettingsStore(db);
  const signed: { key: ApnsKey; request: ApnsRequest }[] = [];
  const answer: { outcome: ApnsOutcome } = { outcome: { status: 200 } };
  const keys = phonePushKeys({
    secrets: secrets.keys,
    settings,
    apns: {
      send: async (key, request) => {
        signed.push({ key, request });
        return answer.outcome;
      },
    },
  });
  const savedText = () => JSON.stringify(db.prepare("SELECT key, value FROM settings").all());
  return { secrets, settings, keys, signed, answer, savedText };
}

describe("the Apple push key", () => {
  it("is kept in Secrets as a hidden entry, and the settings keep only its reference", async () => {
    const { secrets, settings, keys, savedText } = setup();
    expect(keys.has()).toBe(false);
    await keys.set(KEY);
    const [entry] = await secrets.entries();
    expect(settings.getPhonePushKey()).toBe(entry?.ref);
    expect(keys.has()).toBe(true);
    expect(keys.view()).toEqual({ available: true, kept: true });
    expect(savedText()).not.toContain("PRIVATE KEY");
    expect(savedText()).not.toContain("ABC123DEFG");
  });

  it("signs a push with the kept key inside Secrets, and hands Apple the push as asked", async () => {
    const { keys, signed } = setup();
    await keys.set(KEY);
    expect(await keys.send(REQUEST)).toEqual({ status: 200 });
    expect(signed).toHaveLength(1);
    expect(signed[0]?.key.keyId).toBe("ABC123DEFG");
    expect(signed[0]?.key.teamId).toBe("TEAM123456");
    expect(signed[0]?.key.p8).toContain("BEGIN PRIVATE KEY");
    expect(signed[0]?.request).toEqual(REQUEST);
  });

  it("is never spent without a kept key", async () => {
    const { keys, signed } = setup();
    expect(await keys.send(REQUEST)).toEqual({ failed: "no-key" });
    expect(signed).toEqual([]);
  });

  it("is forgotten on Remove, and no push is signed after", async () => {
    const { secrets, settings, keys, signed } = setup();
    await keys.set(KEY);
    await keys.remove();
    expect(settings.getPhonePushKey()).toBeUndefined();
    expect(keys.has()).toBe(false);
    expect(await secrets.entries()).toEqual([]);
    expect(await keys.send(REQUEST)).toEqual({ failed: "no-key" });
    expect(signed).toEqual([]);
  });

  it("replaces the earlier entry when a new key is kept", async () => {
    const { secrets, keys, signed } = setup();
    await keys.set(KEY);
    await keys.set({ ...KEY, keyId: "ZZZ999ZZZ9" });
    expect(await secrets.entries()).toHaveLength(1);
    await keys.send(REQUEST);
    expect(signed.at(-1)?.key.keyId).toBe("ZZZ999ZZZ9");
  });

  it("refuses text that is not a private key", async () => {
    const { keys, settings } = setup();
    await expect(keys.set({ ...KEY, p8: "not a key" })).rejects.toBeInstanceOf(
      UnreadablePhonePushKey,
    );
    expect(settings.getPhonePushKey()).toBeUndefined();
  });

  it("refuses a private key on another curve, since Apple's push keys are P-256", async () => {
    const { keys, settings } = setup();
    const other = generateKeyPairSync("ec", { namedCurve: "secp384r1" })
      .privateKey.export({ type: "pkcs8", format: "pem" })
      .toString();
    await expect(keys.set({ ...KEY, p8: other })).rejects.toBeInstanceOf(UnreadablePhonePushKey);
    expect(settings.getPhonePushKey()).toBeUndefined();
  });

  it("takes a key pasted into a single-line field, its line breaks lost or written as \\n", async () => {
    const { keys } = setup();
    const body = P8.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
    await keys.set({ ...KEY, p8: `-----BEGIN PRIVATE KEY----- ${body} -----END PRIVATE KEY-----` });
    expect(keys.has()).toBe(true);
    expect(normalisedP8(P8.replace(/\n/g, "\\n"))).toBe(P8);
    expect(normalisedP8(`-----BEGIN PRIVATE KEY----- ${body} -----END PRIVATE KEY-----`)).toBe(P8);
  });
});
