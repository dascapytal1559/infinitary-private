import {
  createDecipheriv,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  verify,
} from "node:crypto";
import {
  constants,
  createServer,
  type Http2Server,
  type Http2Session,
  type IncomingHttpHeaders,
} from "node:http2";
import type { AddressInfo } from "node:net";
import { cardLevelOf, wireCardLevel } from "@shared/cardLevel";
import type { Card } from "@shared/cards";
import { type PhonePushRegistration, phonePushWithdrawalSchema } from "@shared/phonePush";
import { SECRETS_WORDS } from "@shared/secrets";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApnsClient, type ApnsKey, type ApnsRequest } from "./apnsClient";
import { cardNotifiers, PhonePushes } from "./phonePush";
import {
  DIRECT_PUSH_TOPIC,
  directPayload,
  directPushFetch,
  PRIORITY_PUSH_HEADER,
} from "./phonePushDirect";
import { ask, fixture, scriptFolder } from "./secrets/settingsTestKit";
import { SomeoneHere } from "./someoneHere";

/**
 * A computer posting card pushes straight to Apple (docs/phone-push.md,
 * "Direct pushes"): upstream's push sender posts through the fork's
 * transport (`directPushFetch`), and the fork's phone registers as any phone
 * does, with a grant it made itself (Kun's design pass, row 28, as the
 * captain approved it). Apple is a local HTTP/2 server that keeps each
 * request it gets and answers with the status a test names, or cuts the
 * connection, resets the push or stays silent as a failing network does; the
 * key is a real P-256 key, so the token's signature is checked with its
 * public half, as Apple does. The relay is a stand-in that refuses the fork
 * phone's grant with 403, as the real relay refuses a grant it did not sign.
 * The phone's side opens the sealed text as the page says a phone does.
 */

const RELAY = "https://relay.test/v1/push";

type Received = {
  headers: IncomingHttpHeaders;
  body: string;
  connection: Http2Session | undefined;
};

let apple: Http2Server;
let received: Received[];
type Answer = { status: number; reason?: string } | "cut" | "reset" | "silent";
let answer: Answer;
/** What Apple answers for one push address, before `answersFirst` and `answer`. */
let answerFor: Map<string, Answer>;
/** What Apple answers first, one each, before `answer`. */
let answersFirst: Answer[];
let connections: Set<Http2Session>;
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

/** An Urgent card's notice, which notifies and never wakes anyone. */
const URGENT = {
  kind: "card" as const,
  cardId: "card-stall-one",
  title: "Decision",
  body: "The venue search has stopped",
  urgent: true as const,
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
  answersFirst = [];
  answerFor = new Map();
  connections = new Set();
  apple = createServer();
  apple.on("session", (session) => {
    connections.add(session);
    session.on("close", () => connections.delete(session));
  });
  apple.on("stream", (stream, headers) => {
    const chunks: Buffer[] = [];
    stream.on("data", (chunk: Buffer) => chunks.push(chunk));
    stream.on("end", () => {
      const connection = stream.session;
      received.push({ headers, body: Buffer.concat(chunks).toString("utf8"), connection });
      const token = String(headers[":path"]).replace("/3/device/", "");
      const now = answerFor.get(token) ?? answersFirst.shift() ?? answer;
      if (now === "silent") return;
      if (now === "cut") {
        connection?.destroy();
        return;
      }
      if (now === "reset") {
        stream.close(constants.NGHTTP2_CANCEL);
        return;
      }
      stream.respond({ ":status": now.status });
      stream.end(now.reason ? JSON.stringify({ reason: now.reason }) : undefined);
    });
  });
  await new Promise<void>((resolve) => apple.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(apple.address() as AddressInfo).port}`;
  authorities = { authorities: { production: url, development: url } };
});

afterEach(async () => {
  for (const session of connections) session.destroy();
  await new Promise<void>((resolve) => apple.close(() => resolve()));
});

/**
 * The fork's phone's registration, as its direct build hands it: an ordinary
 * one, with a grant it made itself in the relay's shape, and the Disaster and
 * Urgent cards choice the build starts on.
 */
function forkPhone(withdrawals = false): PhonePushRegistration {
  return {
    token: "5f3c8e1a9b2d4c6e8f0a1b3c5d7e9f1a2b4c6d8e0f1a3b5c7d9e1f2a4b6c8d0e",
    environment: "production",
    grant: `1797811200.${randomBytes(32).toString("base64url")}`,
    key: randomBytes(32).toString("base64url"),
    cards: "priority",
    ...(withdrawals ? { withdrawals: true as const } : {}),
  };
}

/** The fork's phone once its owner chose Every card in the app's Settings. */
function everyCardPhone(withdrawals = false): PhonePushRegistration {
  return { ...forkPhone(withdrawals), cards: "every" };
}

/** An Android phone's registration, with the relay's grant: its pushes go through FCM. */
function androidPhone(): PhonePushRegistration {
  return {
    service: "fcm",
    token: `dQw4w9WgXcQ:APA91b${"F3kq9Zr2Lm7Tx0Vb5Nc8Hj1Pw4Ys6Ud".repeat(4)}`,
    environment: "production",
    grant: `1797811200.${randomBytes(32).toString("base64url")}`,
    key: randomBytes(32).toString("base64url"),
  };
}

/** An App Store phone's registration, with the relay's grant; its address is not the fork's app's. */
function appStorePhone(): PhonePushRegistration {
  return {
    token: "9a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9",
    environment: "production",
    grant: `1797811200.${randomBytes(32).toString("base64url")}`,
    key: randomBytes(32).toString("base64url"),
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

function sender(
  registrations: () => PhonePushRegistration[],
  problems: string[] = [],
  { keyKept = true, relayStatus = 403 } = {},
) {
  const client = new ApnsClient({ ...authorities, timeoutMs: 200 });
  const forgotten: string[] = [];
  const relayPosts: { url: string; body: string; headers: Headers }[] = [];
  const clock = { now: 5_000_000 };
  const waits: { at: number; run: () => void }[] = [];
  let waited: (() => void) | undefined;
  const later = (run: () => void, ms: number) => {
    waits.push({ at: clock.now + ms, run });
    waited?.();
  };
  const targets = () =>
    registrations().map((registration, at) => ({ deviceId: `phone-${at}`, registration }));
  const pushes: PhonePushes = new PhonePushes({
    targets,
    forget: (_deviceId, grant) => forgotten.push(grant),
    relay: RELAY,
    fetch: directPushFetch({
      relay: RELAY,
      appleKey: { has: () => keyKept, send: (request) => client.send(key, request) },
      targets,
      wanted: (push) => pushes.wanted(push),
      fetch: (async (url: string | URL | Request, init?: RequestInit) => {
        relayPosts.push({
          url: String(url),
          body: String(init?.body),
          headers: new Headers(init?.headers),
        });
        return new Response(null, { status: relayStatus });
      }) as typeof fetch,
      now: () => clock.now,
      later,
      onProblem: (text) => problems.push(text),
    }),
    now: () => clock.now,
    later,
    onProblem: (text) => problems.push(text),
  });
  /**
   * Resolves once every post in flight was answered, or a try waits for its
   * next gap: a waiting try is still in flight, so `settled` alone would not.
   * Call it after the work starts, since `settled` reads only the posts in
   * flight when called.
   */
  const quiet = () =>
    Promise.race([
      pushes.settled(),
      new Promise<void>((resolve) => {
        waited = resolve;
      }),
    ]);
  /** Moves the clock to the next wait and runs it; answers how long that was. */
  const nextWait = async () => {
    waits.sort((a, b) => a.at - b.at);
    const wait = waits.shift();
    if (!wait) throw new Error("nothing waits");
    const ms = wait.at - clock.now;
    clock.now = wait.at;
    const answered = quiet();
    wait.run();
    await answered;
    return ms;
  };
  return { pushes, client, forgotten, relayPosts, clock, waits, quiet, nextWait };
}

describe("a direct card push", () => {
  it("reaches Apple signed with the key, for the fork's app, carrying the relay's words and the card sealed under the phone's key", async () => {
    const phone = forkPhone();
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

  // The captain's alert policy: an Urgent card notifies and never wakes, and a High or Normal one does neither. On the iPhone that is an
  // ordinary notification: it plays the default sound, unlike the silent one on a computer, and passes no Focus, which "time-sensitive" may.
  it("goes for a Disaster and, as an ordinary notification, an Urgent card, never another decision or a reply", async () => {
    const phone = forkPhone();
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
    pushes.send({
      kind: "card",
      cardId: "card-task-stalled",
      title: "Decision",
      body: "The venue search has stopped\nIts crewmate cannot go on.",
      urgent: true,
    });
    pushes.send(NOTICE);
    await pushes.settled();
    client.close();

    const sent = received.map((post) => {
      const { aps, sealed } = JSON.parse(post.body);
      const { cardId } = openAsThePhone(phone.key, sealed);
      return { cardId, level: aps["interruption-level"], sound: aps.sound };
    });
    // Each push is its own request, so the two may arrive in either order.
    expect(sent.sort((a, b) => a.cardId.localeCompare(b.cardId))).toEqual([
      { cardId: NOTICE.cardId, level: "time-sensitive", sound: "default" },
      { cardId: "card-task-stalled", level: "active", sound: "default" },
    ]);
  });

  // Kun's design pass, row 19 (approved by the captain): each phone picks which cards it is pushed.
  it("goes for every card and reply once the phone chose Every card", async () => {
    const phone = everyCardPhone();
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
    await pushes.settled();
    client.close();

    expect(
      received.map((post) => openAsThePhone(phone.key, JSON.parse(post.body).sealed).cardId),
    ).toEqual(["card-pick-venue", "card-venue-answer"]);
  });

  it("withdraws quietly: a background push that wakes the app, delivered once", async () => {
    const phone = forkPhone(true);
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

  // BadDeviceToken goes on to the relay, which refuses the fork phone's own grant, as for any address it cannot use.
  it("forgets a phone Apple no longer knows, on 410 and on BadDeviceToken", async () => {
    for (const refusal of [{ status: 410 }, { status: 400, reason: "BadDeviceToken" }]) {
      answer = refusal;
      const phone = forkPhone();
      received = [];
      const { pushes, client, forgotten, waits } = sender(() => [phone]);
      pushes.send(NOTICE);
      await pushes.settled();
      client.close();
      expect(forgotten).toEqual([phone.grant]);
      // The approved plan for incident alerts: a dead address is not tried again.
      expect(received).toHaveLength(1);
      expect(waits).toEqual([]);
    }
  });

  // An Urgent card's push goes once: only a Disaster's is tried again.
  it("holds a phone's Urgent cards for a minute after Apple answers 429, tries none again, and does not forget it", async () => {
    answer = { status: 429, reason: "TooManyRequests" };
    const problems: string[] = [];
    const { pushes, client, forgotten, clock, waits } = sender(() => [everyCardPhone()], problems);
    pushes.send(URGENT);
    await pushes.settled();
    pushes.send({ ...URGENT, cardId: "card-stall-two" });
    await pushes.settled();
    expect(received).toHaveLength(1);
    clock.now += 61_000;
    pushes.send({ ...URGENT, cardId: "card-stall-three" });
    await pushes.settled();
    client.close();
    expect(received).toHaveLength(2);
    expect(received.map((post) => post.headers["apns-collapse-id"])).toEqual([
      undefined,
      undefined,
    ]);
    expect(waits).toEqual([]);
    expect(forgotten).toEqual([]);
    expect(problems[0]).toContain("429");
  });

  // A defect: a relay 503 held every push, so a relay phone paired beside the
  // fork's phone, an App Store iPhone or an Android phone, muted its priority
  // cards, Urgent cards and withdrawals for a minute.
  it("keeps going to Apple while a relay 503 holds the relay's phones for their minute", async () => {
    const phone = everyCardPhone(true);
    const relayPhone = appStorePhone();
    const android = androidPhone();
    answerFor.set(relayPhone.token, { status: 400, reason: "DeviceTokenNotForTopic" });
    const problems: string[] = [];
    const { pushes, client, forgotten, relayPosts, clock, waits } = sender(
      () => [relayPhone, android, phone],
      problems,
      { relayStatus: 503 },
    );

    pushes.send(NOTICE);
    await pushes.settled();
    clock.now += 30_000;
    const second = { ...NOTICE, cardId: "card-launch-venue", title: "Book the launch venue" };
    pushes.send(second);
    pushes.send(URGENT);
    await pushes.settled();
    pushes.observe([]);
    await pushes.settled();
    client.close();

    expect(relayPosts.map(({ url }) => url)).toEqual([RELAY, RELAY]);
    expect(relayPosts.map(({ body }) => JSON.parse(body).grant).sort()).toEqual(
      [relayPhone.grant, android.grant].sort(),
    );
    expect(problems.filter((line) => line.includes("with 503"))).toEqual([
      "the push relay refused a card push with 503",
      "the push relay refused a card push with 503",
    ]);
    expect(forgotten).toEqual([]);
    const alerts = received.filter(
      (post) =>
        post.headers["apns-push-type"] === "alert" &&
        post.headers[":path"] === `/3/device/${phone.token}`,
    );
    expect(
      alerts.map((post) => openAsThePhone(phone.key, JSON.parse(post.body).sealed).cardId).sort(),
    ).toEqual([NOTICE.cardId, second.cardId, URGENT.cardId].sort());
    // The fork's phone's first withdrawal goes at once, waiting for nothing.
    expect(waits).toEqual([]);
    const withdrawals = received.filter((post) => post.headers["apns-push-type"] === "background");
    expect(withdrawals).toHaveLength(1);
    const withdrawal = phonePushWithdrawalSchema.parse(
      openAsThePhone(phone.key, JSON.parse(withdrawals[0]?.body ?? "").sealed),
    );
    expect(withdrawal.cards.map((card) => card.cardId).sort()).toEqual(
      [NOTICE.cardId, second.cardId, URGENT.cardId].sort(),
    );
  });

  // Kun's design pass, row 28: the phone registers like any phone, so a relay phone's push is the relay's as before.
  it("passes a relay phone's push to the relay unchanged, after Apple says its address is another app's, and an Android phone's without asking Apple", async () => {
    const relayPhone = appStorePhone();
    const android = androidPhone();
    answerFor.set(relayPhone.token, { status: 400, reason: "DeviceTokenNotForTopic" });
    const { pushes, client, relayPosts } = sender(() => [relayPhone, android], [], {
      relayStatus: 204,
    });
    pushes.send(NOTICE);
    await pushes.settled();
    client.close();

    expect(received.map((post) => post.headers[":path"])).toEqual([
      `/3/device/${relayPhone.token}`,
    ]);
    expect(relayPosts.map(({ url }) => url)).toEqual([RELAY, RELAY]);
    expect(relayPosts.map(({ body }) => JSON.parse(body).service).sort()).toEqual(["apns", "fcm"]);
    const post = relayPosts.find(({ body }) => JSON.parse(body).service === "apns");
    expect(post?.headers.get(PRIORITY_PUSH_HEADER)).toBeNull();
    expect(post?.headers.get("content-type")).toBe("application/json");
    const body = JSON.parse(post?.body ?? "");
    expect(Object.keys(body).sort()).toEqual([
      "environment",
      "grant",
      "sealed",
      "service",
      "token",
    ]);
    expect(body).toMatchObject({
      token: relayPhone.token,
      grant: relayPhone.grant,
      environment: "production",
      service: "apns",
    });
    expect(openAsThePhone(relayPhone.key, body.sealed).cardId).toBe(NOTICE.cardId);
  });

  // Every other phone keeps upstream's relay path: once Apple called an address another app's, its pushes no longer wait on Apple.
  it("sends a relay phone's later pushes and withdrawals straight to the relay, even while Apple fails or stays silent", async () => {
    const relayPhone = { ...appStorePhone(), withdrawals: true as const };
    answerFor.set(relayPhone.token, { status: 400, reason: "DeviceTokenNotForTopic" });
    const { pushes, client, relayPosts, waits } = sender(() => [relayPhone], [], {
      relayStatus: 204,
    });
    pushes.send(URGENT);
    await pushes.settled();
    for (const failing of [{ status: 403, reason: "InvalidProviderToken" }, "silent"] as const) {
      answerFor.set(relayPhone.token, failing);
      pushes.send({ ...NOTICE, cardId: `card-after-${received.length}-${relayPosts.length}` });
      await pushes.settled();
    }
    pushes.observe([]);
    await pushes.settled();
    client.close();

    expect(received).toHaveLength(1);
    expect(waits).toEqual([]);
    expect(relayPosts.map(({ url }) => url)).toEqual([
      RELAY,
      RELAY,
      RELAY,
      "https://relay.test/v1/withdraw",
    ]);
    for (const post of relayPosts) expect(post.headers.get(PRIORITY_PUSH_HEADER)).toBeNull();
  });

  // The level is the captain's ask: an Urgent card notifies without waking.
  it("is built to the relay's payload with an ordinary interruption level, so a phone opens either alike", () => {
    expect(JSON.parse(directPayload("S", false, false))).toEqual({
      aps: {
        alert: { body: "A card is ready" },
        sound: "default",
        "mutable-content": 1,
        "interruption-level": "active",
      },
      sealed: "S",
    });
    expect(JSON.parse(directPayload("S", true, true))).toEqual({
      aps: { "content-available": 1 },
      sealed: "S",
    });
  });
});

/**
 * The approved plan for incident alerts: a priority card's push that fails
 * for a short time still reaches the phone, once, since the card stands in
 * for a message that was tried again until it went through. Kun's design
 * pass, row 15, as the captain chose it: the retry lives in the direct
 * transport and goes on until Apple answers, at most an hour.
 */
describe("a priority card's push that got no answer", () => {
  /** The card as the cards broadcast carries it, unread. */
  const waitingCard: Card = {
    id: NOTICE.cardId,
    author: "firstmate",
    priority: 15,
    priorityCard: true as const,
    title: NOTICE.title,
    meta: "first mate",
    body: NOTICE.body,
    actions: [],
    status: "ready",
    createdAt: 1_000_000,
    currentUpdateSeen: false,
  };
  const ids = () =>
    received.map(({ headers }) => [headers["apns-id"], headers["apns-collapse-id"]]);

  it("goes again twice, then is taken: it reaches the phone once and is withdrawn once seen", async () => {
    answersFirst = ["cut", "reset"];
    const phone = forkPhone(true);
    const { pushes, client, clock, waits, quiet, nextWait } = sender(() => [phone]);
    const hourEnds = String((clock.now + 3_600_000) / 1000);
    pushes.send(NOTICE);
    const tried = quiet();
    pushes.observe([waitingCard]);
    await tried;
    expect([await nextWait(), await nextWait()]).toEqual([5_000, 10_000]);

    expect(received).toHaveLength(3);
    // Taken: nothing more goes.
    expect(waits).toEqual([]);
    expect(received.map(({ headers }) => headers["apns-expiration"])).toEqual([
      hourEnds,
      hourEnds,
      hourEnds,
    ]);
    const taken = JSON.parse(received[2]?.body ?? "");
    expect(taken.aps["interruption-level"]).toBe("time-sensitive");
    expect(openAsThePhone(phone.key, taken.sealed).cardId).toBe(NOTICE.cardId);

    pushes.observe([{ ...waitingCard, currentUpdateSeen: true }]);
    await pushes.settled();
    client.close();
    expect(received).toHaveLength(4);
    expect(openAsThePhone(phone.key, JSON.parse(received[3]?.body ?? "").sealed)).toMatchObject({
      kind: "withdraw",
      cards: [{ cardId: NOTICE.cardId }],
    });
  });

  it("goes again after a cut, a reset and silence, which are no refusal, under one id Apple shows once", async () => {
    answersFirst = ["cut", "reset", "silent"];
    const problems: string[] = [];
    const phone = forkPhone();
    const { pushes, client, waits, quiet, nextWait } = sender(() => [phone], problems);
    pushes.send(NOTICE);
    await quiet();
    expect([await nextWait(), await nextWait(), await nextWait()]).toEqual([5_000, 10_000, 20_000]);
    client.close();

    expect(received).toHaveLength(4);
    expect(waits).toEqual([]);
    expect(problems).toEqual([
      "a card push got no answer from Apple: stream",
      "a card push got no answer from Apple: stream",
      "a card push got no answer from Apple: timeout",
    ]);
    // The cut and the silent connection are each followed by a new one; a reset ends only its push.
    const used = [...new Set(received.map((post) => post.connection))];
    expect(received.map((post) => used.indexOf(post.connection))).toEqual([0, 1, 1, 2]);
    const [first] = ids();
    expect(first?.[0]).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(first?.[1]).toBe(first?.[0]);
    expect(ids()).toEqual([first, first, first, first]);
  });

  it("stops once the card is seen, answered or gone", async () => {
    answer = "cut";
    const ends: [string, Card[]][] = [
      ["seen", [{ ...waitingCard, currentUpdateSeen: true }]],
      ["answered", [{ ...waitingCard, awaiting: "answer" }]],
      ["gone", []],
    ];
    for (const [how, broadcast] of ends) {
      received = [];
      const phone = forkPhone();
      const { pushes, client, waits, quiet, nextWait } = sender(() => [phone]);
      pushes.send(NOTICE);
      const tried = quiet();
      pushes.observe([waitingCard]);
      await tried;
      pushes.observe(broadcast);
      // A newer update waiting unread does not start the old push again.
      pushes.observe([waitingCard]);
      await nextWait();
      client.close();
      expect(received, how).toHaveLength(1);
      expect(waits, how).toEqual([]);
    }
  });

  it("stops once the phone hands a new address or a new key, which the sealed tries no longer fit", async () => {
    answer = "cut";
    const phone = forkPhone();
    for (const handed of [
      { ...phone, token: "0".repeat(64) },
      { ...phone, key: forkPhone().key },
    ]) {
      received = [];
      let now = phone;
      const { pushes, client, waits, quiet, nextWait } = sender(() => [now]);
      pushes.send(NOTICE);
      await quiet();
      now = handed;
      await nextWait();
      client.close();
      expect(received).toHaveLength(1);
      expect(waits).toEqual([]);
    }
  });

  it("is tried after growing gaps, and no more once its hour is over", async () => {
    answer = "cut";
    const phone = forkPhone();
    const { pushes, client, clock, waits, quiet, nextWait } = sender(() => [phone]);
    const start = clock.now;
    pushes.send(NOTICE);
    await quiet();
    const gaps: number[] = [];
    let lastTry = 0;
    while (waits.length > 0) {
      const before = received.length;
      gaps.push((await nextWait()) / 1000);
      if (received.length > before) lastTry = clock.now - start;
    }
    client.close();
    expect(gaps.slice(0, 8)).toEqual([5, 10, 20, 40, 80, 160, 300, 300]);
    // The next gap, five minutes, would pass the hour.
    expect(lastTry).toBe(3_315_000);
  });

  it("ends at Apple's answer, a 503 or a 429 too, and that phone's next minute is held", async () => {
    for (const refusal of [{ status: 503 }, { status: 429, reason: "TooManyRequests" }]) {
      answersFirst = [refusal];
      received = [];
      const problems: string[] = [];
      const { pushes, client, clock, waits } = sender(() => [forkPhone()], problems);
      pushes.send(NOTICE);
      await pushes.settled();
      expect(received).toHaveLength(1);
      expect(waits).toEqual([]);
      // The sender's own line follows, in the relay's words the transport answered it in.
      expect(problems).toEqual([
        `Apple refused a card push with ${refusal.status}${refusal.reason ? ` ${refusal.reason}` : ""}`,
        "the push relay refused a card push with 429",
      ]);
      clock.now += 59_000;
      pushes.send({ ...NOTICE, cardId: "card-deploy-failing" });
      await pushes.settled();
      expect(received).toHaveLength(1);
      clock.now += 2_000;
      pushes.send({ ...NOTICE, cardId: "card-deploy-failing" });
      await pushes.settled();
      client.close();
      expect(received).toHaveLength(2);
    }
  });
});

describe("the home's notifiers", () => {
  const priorityCard = {
    id: "card-incident",
    author: "firstmate" as const,
    priority: 15,
    priorityCard: true as const,
    title: "The deploy is failing",
    meta: "first mate",
    body: "Two checks failed on main.",
    actions: [],
    status: "ready" as const,
    createdAt: 1_000_000,
    currentUpdateSeen: false,
  };
  function homeNotifiers(
    phone: PhonePushRegistration,
    sent: ApnsRequest[],
    {
      keyKept = true,
      someoneHere = new SomeoneHere(),
      browsers,
    }: {
      keyKept?: boolean;
      someoneHere?: SomeoneHere;
      browsers?: Parameters<typeof cardNotifiers>[0]["browsers"];
    } = {},
  ) {
    // What was last observed, as `EndedCards.stack` would hold it.
    let shown: Card[] = [];
    const notifiers = cardNotifiers({
      stack: () => shown,
      notifications: { supported: () => false, focused: () => false, show: () => {} },
      someoneHere,
      ...(browsers ? { browsers } : {}),
      switchedOn: () => true,
      appleKey: {
        has: () => keyKept,
        send: async (request: ApnsRequest) => {
          sent.push(request);
          return { status: 200 };
        },
      },
      phones: {
        pushTargets: () => [{ deviceId: "phone-0", registration: phone }],
        forgetPush: () => {},
        letterBoxes: () => [],
        noteLetterRead: () => {},
        takeLetter: () => "ignored",
      },
      relay: "https://relay.test/v1/push",
      every: () => () => {},
      onProblem: () => {},
    } as unknown as Parameters<typeof cardNotifiers>[0]);
    return {
      ...notifiers,
      observe: (cards: Card[]) => {
        shown = cards;
        notifiers.observe(cards);
      },
    };
  }
  /**
   * Every post the notifiers have begun has reached the key: the stand-ins answer at once, so a post waits on
   * promises alone and the event loop's next turn comes after them all.
   */
  const postsMade = () => new Promise<void>((resolve) => setImmediate(resolve));
  async function homeWith(keyKept: boolean) {
    const sent: ApnsRequest[] = [];
    const phone = forkPhone();
    const notifier = homeNotifiers(phone, sent, { keyKept });
    // The first broadcast is the stage as it stood; a card is new from the second.
    notifier.observe([]);
    notifier.observe([priorityCard]);
    await postsMade();
    return { sent: sent.map(({ token }) => token), phone };
  }

  it("send the fork's phone its push through the key while the key is kept", async () => {
    const { sent, phone } = await homeWith(true);
    expect(sent).toEqual([phone.token]);
  });

  // docs/browser-door.md, "Notifications": a paired browser hears the moments a phone hears, the
  // Disaster that does not wait for the captain to leave the computer among them.
  it("send a paired browser a Disaster at once, while someone is at the computer", () => {
    const heard: string[] = [];
    const someoneHere = new SomeoneHere();
    someoneHere.own(true);
    const notifier = homeNotifiers(forkPhone(), [], {
      someoneHere,
      browsers: {
        any: () => true,
        send: (notice) => void heard.push(notice.cardId),
      },
    });
    notifier.observe([]);
    notifier.observe([priorityCard]);
    expect(heard).toEqual([priorityCard.id]);
  });

  /** The rank of a task nobody raised, which leaves its cards' level to their marks and the app's own table. */
  const NORMAL_TASK = 2;

  /** A home whose phone is `phone`, with someone at its computer, a crewmate's own decision and a real secret approval up. */
  async function homeWithApproval(phone: PhonePushRegistration) {
    const secrets = fixture();
    await secrets.put("release-key");
    const script = await scriptFolder();
    const sent: ApnsRequest[] = [];
    const someoneHere = new SomeoneHere();
    someoneHere.own(true);
    const notifier = homeNotifiers(phone, sent, { someoneHere });
    const others: Card[] = [];
    const broadcast = () =>
      notifier.observe(
        [
          ...others,
          ...secrets.up().map((card) => ({
            ...card,
            author: "host" as const,
            priority: 0,
            status: "ready" as const,
            createdAt: 1_000_000,
          })),
        ].map((card) => {
          const level = cardLevelOf(card, NORMAL_TASK);
          return { ...card, ...wireCardLevel(level) };
        }),
      );
    broadcast();

    const use = await ask(secrets, script, "task-dns", "dns", ["/bin/sh", script.script]);
    const [approval] = secrets.up();
    // A crewmate's own decision is no approval, even under a use card's id.
    const { priorityCard: _mark, ...plain } = priorityCard;
    others.push({
      ...plain,
      id: "card-secrets-use-venue",
      author: "crewmate",
      priority: 10,
      title: "Pick the venue",
      actions: [{ id: "east", label: "East hall", default: true }],
    });
    broadcast();
    return { sent, someoneHere, secrets, use, approval, broadcast };
  }

  // The captain's alert policy retires the secret approval's push at once: it waits as any other card does until the
  // person leaves the computer, and is withdrawn once answered.
  it("hold a secret approval from a phone that chose Every card with every other decision, and withdraw it once answered", async () => {
    const phone = everyCardPhone(true);
    const { sent, someoneHere, secrets, use, approval, broadcast } = await homeWithApproval(phone);
    await postsMade();
    expect(sent).toEqual([]);

    someoneHere.own(false);
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    const alerts = sent.map(({ pushType, body }) => {
      const { aps, sealed } = JSON.parse(body);
      return { pushType, aps, opened: openAsThePhone(phone.key, sealed) };
    });
    const ofCard = (id: string | undefined) => alerts.find(({ opened }) => opened.cardId === id);
    expect(ofCard("card-secrets-use-venue")?.pushType).toBe("alert");
    const alert = ofCard(approval?.id);
    if (!alert) throw new Error("The approval sent no push.");
    const { opened } = alert;
    expect(alert.pushType).toBe("alert");
    // Not a priority card: a Focus the captain set still holds it.
    expect(alert.aps["interruption-level"]).toBe("active");
    expect(JSON.stringify(opened)).toContain("release-key");
    expect(JSON.stringify(opened)).not.toContain("invented-release-key");

    await secrets.click(SECRETS_WORDS.once, approval);
    await secrets.ended(use.request);
    broadcast();
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[2]?.pushType).toBe("background");
    expect(openAsThePhone(phone.key, JSON.parse(sent[2]?.body ?? "").sealed)).toMatchObject({
      kind: "withdraw",
      cards: [{ cardId: approval?.id }],
    });
  });

  // The same policy: a request to allow a secret is High, which notifies nobody.
  it("never send a secret approval or an ordinary decision to a phone on the narrower choice, here or away", async () => {
    const phone = forkPhone(true);
    const { sent, someoneHere, broadcast } = await homeWithApproval(phone);
    await postsMade();
    expect(sent).toEqual([]);

    someoneHere.own(false);
    broadcast();
    await postsMade();
    expect(sent).toEqual([]);
  });

  // The same policy: Urgent notifies them once nobody is at a computer; only a Disaster interrupts before.
  it("hold a stalled task's Urgent card from a phone on the narrower choice while someone is at a computer, and push it once, as an ordinary notification, when they leave", async () => {
    const phone = forkPhone();
    const sent: ApnsRequest[] = [];
    const someoneHere = new SomeoneHere();
    someoneHere.own(true);
    const notifier = homeNotifiers(phone, sent, { someoneHere });
    const { priorityCard: _mark, ...plain } = priorityCard;
    const stall: Card = {
      ...plain,
      id: "card-stall-t1",
      author: "host",
      title: "The venue search has stopped",
      actions: [{ id: "restart", label: "Start it again", default: true }],
    };
    const stage = [{ ...stall, ...wireCardLevel(cardLevelOf(stall, NORMAL_TASK)) }];
    notifier.observe([]);
    notifier.observe(stage);
    await postsMade();
    expect(sent).toEqual([]);

    someoneHere.own(false);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    notifier.observe(stage);
    await postsMade();
    expect(
      sent.map(({ pushType, body }) => {
        const { aps, sealed } = JSON.parse(body);
        const { cardId } = openAsThePhone(phone.key, sealed);
        return { cardId, pushType, level: aps["interruption-level"], sound: aps.sound };
      }),
    ).toEqual([{ cardId: stall.id, pushType: "alert", level: "active", sound: "default" }]);
  });

  // A Normal or High card sent that phone nothing, so its rise to Urgent is the first the phone hears of it. A
  // phone that chose Every card heard it when it arrived.
  it("send a card that rises from Normal through High to Urgent to a phone on the narrower choice, and not again to one on Every card", async () => {
    const venue: Card = {
      ...priorityCard,
      priorityCard: undefined,
      id: "card-pick-venue",
      author: "crewmate",
      title: "Pick the venue",
      actions: [{ id: "east", label: "East hall", default: true }],
    };
    const pushedAfterEach = async (phone: PhonePushRegistration) => {
      const sent: ApnsRequest[] = [];
      const notifier = homeNotifiers(phone, sent);
      const counts: number[] = [];
      for (const stage of [
        [],
        [venue],
        [{ ...venue, level: "front" as const }],
        [{ ...venue, level: "high" as const }],
      ]) {
        notifier.observe(stage);
        await postsMade();
        counts.push(sent.length);
      }
      return counts;
    };
    expect(await pushedAfterEach(forkPhone())).toEqual([0, 0, 0, 1]);
    expect(await pushedAfterEach(everyCardPhone())).toEqual([0, 1, 1, 1]);
  });

  // Kun's design pass, row 28: with no key kept, the push goes to the relay as upstream's sender posts it.
  it("send the fork's phone's push to the relay and none through the key while no key is kept", async () => {
    const relayed: string[] = [];
    vi.stubGlobal("fetch", async (url: string | URL | Request) => {
      relayed.push(String(url));
      return new Response(null, { status: 403 });
    });
    try {
      const { sent } = await homeWith(false);
      expect(sent).toEqual([]);
      expect(relayed).toEqual(["https://relay.test/v1/push"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
