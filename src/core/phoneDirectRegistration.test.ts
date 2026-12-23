import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PhonePushRegistration } from "@shared/phonePush";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { PairingPushRecords } from "./devices/pairingPushRecords";
import { answerPhoneAsk } from "./phoneAsks";

/**
 * The fork's phone hands its computer an ordinary registration, with a grant
 * it made itself in the relay's shape (docs/phone-push.md, "Direct pushes"):
 * Kun's design pass, row 28, as the captain approved it, "the phone
 * registers like any phone", so the computer keeps it as it keeps every
 * phone's and needs no second kind of registration.
 */

const PHONE = "phone-1";

/** The fork's phone's registration, as its direct build hands it. */
function forkPhone(overrides: Partial<PhonePushRegistration> = {}): PhonePushRegistration {
  return {
    token: "5f3c8e1a9b2d4c6e8f0a1b3c5d7e9f1a2b4c6d8e0f1a3b5c7d9e1f2a4b6c8d0e",
    environment: "production",
    grant: `1797811200.${randomBytes(32).toString("base64url")}`,
    key: randomBytes(32).toString("base64url"),
    cards: "priority",
    ...overrides,
  } as PhonePushRegistration;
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

describe("the fork's phone's registration record", () => {
  it("is kept in pushes.json like any phone's, with no second file, and comes back whole after a restart", () => {
    const dir = scratchDir("infinitary-push-direct-");
    const { records, file } = open(dir);
    const phone = forkPhone({ withdrawals: true });
    expect(records.set(PHONE, phone)).toEqual({ kept: true });
    expect(file("pushes.json").devices[PHONE]).toMatchObject({
      token: phone.token,
      grant: phone.grant,
      key: phone.key,
    });
    expect(() => file("push-direct.json")).toThrow();
    const [target] = open(dir).records.targets([{ id: PHONE }]);
    expect(target).toEqual({ deviceId: PHONE, registration: phone });
  });

  it("has its box of letters read, as any phone's is", () => {
    const { records } = open(scratchDir("infinitary-push-direct-"));
    const phone = forkPhone();
    records.set(PHONE, phone);
    expect(records.letterBoxes([{ id: PHONE }])).toEqual([{ deviceId: PHONE, key: phone.key }]);
  });

  it("is forgotten when its grant is refused, but not for another grant", () => {
    const dir = scratchDir("infinitary-push-direct-");
    const { records } = open(dir);
    const phone = forkPhone();
    records.set(PHONE, phone);
    records.forget(PHONE, forkPhone().grant);
    expect(records.targets([{ id: PHONE }])).toHaveLength(1);
    records.forget(PHONE, phone.grant);
    expect(records.targets([{ id: PHONE }])).toEqual([]);
    expect(open(dir).records.targets([{ id: PHONE }])).toEqual([]);
  });

  it("is replaced by a registration the phone hands later", () => {
    const { records } = open(scratchDir("infinitary-push-direct-"));
    records.set(PHONE, forkPhone());
    const again = forkPhone({ token: "a".repeat(64) });
    records.set(PHONE, again);
    expect(records.targets([{ id: PHONE }])[0]?.registration).toEqual(again);
  });
});

describe("a computer handed the fork's phone's registration", () => {
  function ask(registration: unknown) {
    const kept: unknown[] = [];
    const answered = (async () =>
      answerPhoneAsk(
        {
          sharing: { recordPhone: () => {} },
          devices: {
            setPush: (_view: string, value: unknown) => {
              kept.push(value);
              return { kept: true };
            },
            setPhoneTailscale: () => {},
          },
        } as unknown as Parameters<typeof answerPhoneAsk>[0],
        "inf:devices:push",
        [registration],
        { kind: "captain", view: PHONE },
      ))();
    return { answered, kept };
  }

  it("keeps it as it keeps any phone's, and asks for no Apple push key", async () => {
    const { answered, kept } = ask(forkPhone());
    expect(await answered).toEqual({ kept: true });
    expect(kept).toHaveLength(1);
  });

  it("refuses the second kind of registration an earlier fork phone handed, with no grant", async () => {
    const { answered, kept } = ask({
      direct: true,
      token: "5f3c8e1a9b2d4c6e8f0a1b3c5d7e9f1a2b4c6d8e0f1a3b5c7d9e1f2a4b6c8d0e",
      environment: "production",
      key: randomBytes(32).toString("base64url"),
    });
    await expect(answered).rejects.toThrow();
    expect(kept).toEqual([]);
  });
});
