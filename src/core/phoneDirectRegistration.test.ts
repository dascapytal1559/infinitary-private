import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DirectPhonePushRegistration, PhonePushRegistration } from "@shared/phonePush";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { PairingPushRecords } from "./devices/pairingPushRecords";
import { answerPhoneAsk } from "./phoneAsks";

/**
 * A phone that hands the computer its push address with no relay grant
 * (docs/phone-push.md, "Direct pushes"): the computer keeps it in its own
 * file beside the relay's, and accepts it only while it holds the Apple push
 * key to sign for it.
 */

const PHONE = "phone-1";

function direct(overrides: Partial<DirectPhonePushRegistration> = {}): DirectPhonePushRegistration {
  return {
    direct: true,
    token: "5f3c8e1a9b2d4c6e8f0a1b3c5d7e9f1a2b4c6d8e0f1a3b5c7d9e1f2a4b6c8d0e",
    environment: "production",
    key: randomBytes(32).toString("base64url"),
    ...overrides,
  };
}

function open(dir: string, clock = { now: 1_795_000_000_000 }) {
  mkdirSync(dir, { recursive: true });
  const records = new PairingPushRecords(
    dir,
    () => clock.now,
    (name, value) => writeFileSync(join(dir, name), JSON.stringify(value)),
    () => {},
    "computer-a",
  );
  records.load();
  return { records, file: (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8")) };
}

describe("a direct registration's record", () => {
  it("is kept in push-direct.json, leaves pushes.json to older apps, and comes back whole after a restart", () => {
    const dir = scratchDir("infinitary-push-direct-");
    const { records, file } = open(dir);
    const phone = direct({ withdrawals: true });
    expect(records.set(PHONE, phone)).toEqual({ kept: true });
    expect(Object.keys(file("push-direct.json").devices[PHONE]).sort()).toEqual([
      "at",
      "environment",
      "key",
      "token",
    ]);
    expect(file("pushes.json").devices[PHONE]).toBeUndefined();
    const [target] = open(dir).records.targets([{ id: PHONE }]);
    expect(target).toEqual({ deviceId: PHONE, registration: phone });
  });

  it("leaves no letters, which a relay box would hold", () => {
    const { records } = open(scratchDir("infinitary-push-direct-"));
    records.set(PHONE, direct());
    expect(records.letterBoxes([{ id: PHONE }])).toEqual([]);
  });

  it("is forgotten when Apple refuses its address, but not for another address", () => {
    const dir = scratchDir("infinitary-push-direct-");
    const { records } = open(dir);
    const phone = direct();
    records.set(PHONE, phone);
    records.forgetDirect(PHONE, "b".repeat(64));
    expect(records.targets([{ id: PHONE }])).toHaveLength(1);
    records.forgetDirect(PHONE, phone.token);
    expect(records.targets([{ id: PHONE }])).toEqual([]);
    expect(open(dir).records.targets([{ id: PHONE }])).toEqual([]);
  });

  it("is replaced by a relay registration the phone hands later, and the reverse", () => {
    const { records } = open(scratchDir("infinitary-push-direct-"));
    const relay: PhonePushRegistration = {
      token: "a".repeat(64),
      environment: "production",
      grant: `1797000000.${randomBytes(32).toString("base64url")}`,
      key: randomBytes(32).toString("base64url"),
    };
    records.set(PHONE, direct());
    records.set(PHONE, relay);
    expect(records.targets([{ id: PHONE }])[0]?.registration).toEqual(relay);
    const again = direct();
    records.set(PHONE, again);
    expect(records.targets([{ id: PHONE }])[0]?.registration).toEqual(again);
  });
});

describe("a computer asked for a direct registration", () => {
  function ask(keyKept: boolean, registration: PhonePushRegistration) {
    const kept: unknown[] = [];
    const answered = answerPhoneAsk(
      {
        sharing: { recordPhone: () => {} },
        devices: {
          setPush: (_view: string, value: unknown) => {
            kept.push(value);
            return { kept: true };
          },
          setPhoneTailscale: () => {},
        },
        phonePushKeys: { has: () => keyKept },
      } as unknown as Parameters<typeof answerPhoneAsk>[0],
      "inf:devices:push",
      [registration],
      { kind: "captain", view: PHONE },
    );
    return { answered, kept };
  }

  it("keeps it while it holds the key", async () => {
    const { answered, kept } = ask(true, direct());
    expect(await answered).toEqual({ kept: true });
    expect(kept).toHaveLength(1);
  });

  it("answers kept: false and keeps nothing while it holds no key", async () => {
    const { answered, kept } = ask(false, direct());
    expect(await answered).toEqual({ kept: false });
    expect(kept).toEqual([]);
  });

  it("keeps a relay registration with no key, as every phone's was before", async () => {
    const { answered, kept } = ask(false, {
      token: "a".repeat(64),
      environment: "production",
      grant: `1797000000.${randomBytes(32).toString("base64url")}`,
      key: randomBytes(32).toString("base64url"),
    });
    expect(await answered).toEqual({ kept: true });
    expect(kept).toHaveLength(1);
  });
});
