import {
  createDecipheriv,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  verify,
} from "node:crypto";
import { createServer, type Http2Server, type IncomingHttpHeaders } from "node:http2";
import type { AddressInfo } from "node:net";
import { type Card, PRIORITY_CARD_BAND } from "@shared/cards";
import { DIRECT_PUSH_TOPIC, type DirectPhonePushRegistration } from "@shared/phonePush";
import { SECRETS_WORDS } from "@shared/secrets";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApnsClient, type ApnsKey, type ApnsRequest } from "./apnsClient";
import { cardNotifiers, directPayload, PhonePushes } from "./phonePush";
import { ask, fixture, scriptFolder } from "./secrets/settingsTestKit";
import { SomeoneHere } from "./someoneHere";

/**
 * A computer posting card pushes straight to Apple (docs/phone-push.md,
 * "Direct pushes"). Apple is a local HTTP/2 server that keeps each request
 * it gets and answers with the status a test names; the key is a real P-256
 * key, so the token's signature is checked with its public half, as Apple
 * does. The phone's side opens the sealed text as the page says a phone does.
 */

type Received = { headers: IncomingHttpHeaders; body: string };

let apple: Http2Server;
let received: Received[];
let answer: { status: number; reason?: string };
let authorities: ConstructorParameters<typeof ApnsClient>[0];
let key: ApnsKey;
let publicKey: KeyObject;

/** A priority card's notice, which a direct phone is pushed. */
const NOTICE = {
  kind: "card" as const,
  cardId: "card-launch-week",
  title: "Plan the launch week",
  body: "Three dates fit; pick one.",
  priority: true as const,
};

beforeEach(async () => {
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  key = {
    p8: pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    keyId: "ABC123DEFG",
    teamId: "TEAM123456",
  };
  publicKey = pair.publicKey;
  received = [];
  answer = { status: 200 };
  apple = createServer();
  apple.on("stream", (stream, headers) => {
    const chunks: Buffer[] = [];
    stream.on("data", (chunk: Buffer) => chunks.push(chunk));
    stream.on("end", () => {
      received.push({ headers, body: Buffer.concat(chunks).toString("utf8") });
      stream.respond({ ":status": answer.status });
      stream.end(answer.reason ? JSON.stringify({ reason: answer.reason }) : undefined);
    });
  });
  await new Promise<void>((resolve) => apple.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(apple.address() as AddressInfo).port}`;
  authorities = { authorities: { production: url, development: url } };
});

afterEach(async () => {
  await new Promise<void>((resolve) => apple.close(() => resolve()));
});

function direct(withdrawals = false): DirectPhonePushRegistration {
  return {
    direct: true,
    token: "5f3c8e1a9b2d4c6e8f0a1b3c5d7e9f1a2b4c6d8e0f1a3b5c7d9e1f2a4b6c8d0e",
    environment: "production",
    key: randomBytes(32).toString("base64url"),
    ...(withdrawals ? { withdrawals: true as const } : {}),
  };
}

/** What the phone does with the sealed text: AES-256-GCM open of nonce, ciphertext, tag. */
function openAsThePhone(keyText: string, sealed: string): { title: string; cardId: string } {
  const raw = Buffer.from(sealed, "base64url");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(keyText, "base64url"),
    raw.subarray(0, 12),
  );
  decipher.setAuthTag(raw.subarray(raw.length - 16));
  const text = Buffer.concat([
    decipher.update(raw.subarray(12, raw.length - 16)),
    decipher.final(),
  ]);
  return JSON.parse(text.toString("utf8"));
}

function sender(registrations: () => DirectPhonePushRegistration[], problems: string[] = []) {
  const client = new ApnsClient(authorities);
  const forgotten: string[] = [];
  const clock = { now: 5_000_000 };
  const pushes = new PhonePushes({
    targets: () =>
      registrations().map((registration, at) => ({ deviceId: `phone-${at}`, registration })),
    forget: () => {
      throw new Error("a direct phone has no relay grant to forget");
    },
    forgetDirect: (_deviceId, token) => forgotten.push(token),
    direct: (request) => client.send(key, request),
    relay: "https://relay.test/v1/push",
    fetch: (() => {
      throw new Error("a direct phone is never posted to the relay");
    }) as unknown as typeof fetch,
    now: () => clock.now,
    onProblem: (text) => problems.push(text),
  });
  return { pushes, client, forgotten, clock };
}

describe("a direct card push", () => {
  it("reaches Apple signed with the key, for the fork's app, carrying the relay's words and the card sealed under the phone's key", async () => {
    const phone = direct();
    const { pushes, client, clock } = sender(() => [phone]);
    pushes.send(NOTICE);
    await pushes.settled();
    client.close();

    expect(received).toHaveLength(1);
    const [post] = received;
    expect(post?.headers[":method"]).toBe("POST");
    expect(post?.headers[":path"]).toBe(`/3/device/${phone.token}`);
    expect(post?.headers["apns-topic"]).toBe("capytal.phoneapps.infinitary");
    expect(DIRECT_PUSH_TOPIC).toBe("capytal.phoneapps.infinitary");
    expect(post?.headers["apns-push-type"]).toBe("alert");
    expect(post?.headers["apns-priority"]).toBe("10");
    // Apple keeps an undelivered alert for an hour.
    expect(post?.headers["apns-expiration"]).toBe(String((clock.now + 3_600_000) / 1000));

    const [header, claims, signature] = String(post?.headers.authorization)
      .replace("bearer ", "")
      .split(".");
    expect(JSON.parse(Buffer.from(header ?? "", "base64url").toString())).toEqual({
      alg: "ES256",
      kid: "ABC123DEFG",
    });
    expect(JSON.parse(Buffer.from(claims ?? "", "base64url").toString())).toMatchObject({
      iss: "TEAM123456",
    });
    expect(
      verify(
        "sha256",
        Buffer.from(`${header}.${claims}`),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature ?? "", "base64url"),
      ),
    ).toBe(true);

    const body = JSON.parse(post?.body ?? "");
    expect(body.aps).toEqual({
      alert: { body: "A card is ready" },
      sound: "default",
      "mutable-content": 1,
      "interruption-level": "time-sensitive",
    });
    expect(openAsThePhone(phone.key, body.sealed)).toMatchObject({
      title: NOTICE.title,
      cardId: NOTICE.cardId,
    });
    for (const word of ["Plan", "launch", "Three dates", phone.key])
      expect(post?.body).not.toContain(word);
  });

  // The captain's ask: the fork's phone is notified of priority cards alone, not of every decision.
  it("goes only for a priority card, never an ordinary decision or reply", async () => {
    const phone = direct();
    const { pushes, client } = sender(() => [phone]);
    pushes.send({
      kind: "card",
      cardId: "card-pick-venue",
      title: "Decision",
      body: "Pick the venue\nTwo halls are free that week.",
    });
    pushes.send({
      kind: "reply",
      cardId: "card-venue-answer",
      title: "Reply",
      body: "Pick the venue\nThe east hall holds 200.",
    });
    pushes.send(NOTICE);
    await pushes.settled();
    client.close();

    expect(
      received.map((post) => openAsThePhone(phone.key, JSON.parse(post.body).sealed).cardId),
    ).toEqual([NOTICE.cardId]);
  });

  it("withdraws quietly: a background push that wakes the app, delivered once", async () => {
    const phone = direct(true);
    const { pushes, client } = sender(() => [phone]);
    pushes.send(NOTICE);
    await pushes.settled();
    pushes.observe([]);
    await pushes.settled();
    client.close();

    const withdrawal = received.find((post) => post.headers["apns-push-type"] === "background");
    expect(withdrawal?.headers["apns-priority"]).toBe("5");
    expect(withdrawal?.headers["apns-expiration"]).toBe("0");
    const body = JSON.parse(withdrawal?.body ?? "");
    expect(body.aps).toEqual({ "content-available": 1 });
    expect(body.aps.alert).toBeUndefined();
  });

  it("forgets a phone Apple no longer knows, on 410 and on BadDeviceToken", async () => {
    for (const refusal of [{ status: 410 }, { status: 400, reason: "BadDeviceToken" }]) {
      answer = refusal;
      const phone = direct();
      const { pushes, client, forgotten } = sender(() => [phone]);
      pushes.send(NOTICE);
      await pushes.settled();
      client.close();
      expect(forgotten).toEqual([phone.token]);
    }
  });

  it("holds a phone for a minute after Apple answers 429, and does not forget it", async () => {
    answer = { status: 429, reason: "TooManyRequests" };
    const problems: string[] = [];
    const { pushes, client, forgotten, clock } = sender(() => [direct()], problems);
    pushes.send(NOTICE);
    await pushes.settled();
    pushes.send({ ...NOTICE, cardId: "card-two" });
    await pushes.settled();
    expect(received).toHaveLength(1);
    clock.now += 61_000;
    pushes.send({ ...NOTICE, cardId: "card-three" });
    await pushes.settled();
    client.close();
    expect(received).toHaveLength(2);
    expect(forgotten).toEqual([]);
    expect(problems[0]).toContain("429");
  });

  it("is built to the relay's payload, so a phone opens either alike", () => {
    expect(JSON.parse(directPayload("S", false, false))).toEqual({
      aps: { alert: { body: "A card is ready" }, sound: "default", "mutable-content": 1 },
      sealed: "S",
    });
    expect(JSON.parse(directPayload("S", true, true))).toEqual({
      aps: { "content-available": 1 },
      sealed: "S",
    });
  });
});

describe("the home's notifiers", () => {
  const priorityCard = {
    id: "card-incident",
    author: "firstmate" as const,
    priority: PRIORITY_CARD_BAND,
    title: "The deploy is failing",
    meta: "first mate",
    body: "Two checks failed on main.",
    actions: [],
    status: "ready" as const,
    createdAt: 1_000_000,
    currentUpdateSeen: false,
  };
  function homeNotifiers(
    phone: DirectPhonePushRegistration,
    sent: ApnsRequest[],
    { keyKept = true, someoneHere = new SomeoneHere() } = {},
  ) {
    return cardNotifiers({
      notifications: { supported: () => false, focused: () => false, show: () => {} },
      someoneHere,
      switchedOn: () => true,
      direct: {
        has: () => keyKept,
        send: async (request: ApnsRequest) => {
          sent.push(request);
          return { status: 200 };
        },
      },
      phones: {
        pushTargets: () => [{ deviceId: "phone-0", registration: phone }],
        forgetPush: () => {},
        forgetDirectPush: () => {},
        letterBoxes: () => [],
        noteLetterRead: () => {},
        takeLetter: () => "ignored",
      },
      relay: "https://relay.test/v1/push",
      every: () => () => {},
      onProblem: () => {},
    } as unknown as Parameters<typeof cardNotifiers>[0]);
  }
  async function homeWith(keyKept: boolean) {
    const sent: ApnsRequest[] = [];
    const phone = direct();
    const notifier = homeNotifiers(phone, sent, { keyKept });
    // The first broadcast is the stage as it stood; a card is new from the second.
    notifier.observe([]);
    notifier.observe([priorityCard]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { sent: sent.map(({ token }) => token), phone };
  }

  it("send a direct phone its push while the key is kept", async () => {
    const { sent, phone } = await homeWith(true);
    expect(sent).toEqual([phone.token]);
  });

  // The captain's pick on HOS-68's plan: "Alert me for secret approvals too", as approvals can be given on the phone.
  it("send a direct phone a secret approval at once and withdraw it once answered, and no other decision", async () => {
    const secrets = fixture();
    await secrets.put("release-key");
    const script = await scriptFolder();
    const phone = direct(true);
    const sent: ApnsRequest[] = [];
    const someoneHere = new SomeoneHere();
    someoneHere.own(true);
    const notifier = homeNotifiers(phone, sent, { someoneHere });
    const others: Card[] = [];
    const broadcast = () =>
      notifier.observe([
        ...others,
        ...secrets.up().map((card) => ({
          ...card,
          author: "host" as const,
          priority: 0,
          status: "ready" as const,
          createdAt: 1_000_000,
        })),
      ]);
    broadcast();

    const use = await ask(secrets, script, "task-dns", "dns", ["/bin/sh", script.script]);
    const [approval] = secrets.up();
    // A crewmate's own decision is no approval, even under a use card's id.
    others.push({
      ...priorityCard,
      id: "card-secrets-use-venue",
      author: "crewmate",
      priority: 10,
      title: "Pick the venue",
      actions: [{ id: "east", label: "East hall", default: true }],
    });
    broadcast();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const alert = JSON.parse(sent[0]?.body ?? "");
    const opened = openAsThePhone(phone.key, alert.sealed);
    expect(sent[0]?.pushType).toBe("alert");
    // Not a priority card: a Focus the captain set still holds it.
    expect(alert.aps).not.toHaveProperty("interruption-level");
    expect(opened.cardId).toBe(approval?.id);
    expect(JSON.stringify(opened)).toContain("release-key");
    expect(JSON.stringify(opened)).not.toContain("invented-release-key");

    await secrets.click(SECRETS_WORDS.once, approval);
    await secrets.ended(use.request);
    broadcast();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]?.pushType).toBe("background");
    expect(openAsThePhone(phone.key, JSON.parse(sent[1]?.body ?? "").sealed)).toMatchObject({
      kind: "withdraw",
      cards: [{ cardId: approval?.id }],
    });
    // The decision beside it stays on the stage, and leaving the computer sends it to no phone.
    someoneHere.own(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent).toHaveLength(2);
  });

  it("send a direct phone nothing while no key is kept", async () => {
    const { sent } = await homeWith(false);
    expect(sent).toEqual([]);
  });
});
