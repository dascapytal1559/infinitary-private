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
import { type Card, PRIORITY_CARD_BAND } from "@shared/cards";
import {
  DIRECT_PUSH_TOPIC,
  type DirectPhonePushRegistration,
  phonePushWithdrawalSchema,
} from "@shared/phonePush";
import { SECRETS_WORDS } from "@shared/secrets";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApnsClient, type ApnsKey, type ApnsRequest } from "./apnsClient";
import { cardNotifiers, directPayload, PhonePushes } from "./phonePush";
import { ask, fixture, scriptFolder } from "./secrets/settingsTestKit";
import { SomeoneHere } from "./someoneHere";

/**
 * A computer posting card pushes straight to Apple (docs/phone-push.md,
 * "Direct pushes"). Apple is a local HTTP/2 server that keeps each request
 * it gets and answers with the status a test names, or cuts the connection,
 * resets the push or stays silent as a failing network does; the key is a
 * real P-256 key, so the token's signature is checked with its public half,
 * as Apple does. The phone's side opens the sealed text as the page says a
 * phone does.
 */

type Received = {
  headers: IncomingHttpHeaders;
  body: string;
  connection: Http2Session | undefined;
};

let apple: Http2Server;
let received: Received[];
type Answer = { status: number; reason?: string } | "cut" | "reset" | "silent";
let answer: Answer;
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

/** A secret approval's notice, the other kind a direct phone is pushed. */
const APPROVAL = {
  kind: "card" as const,
  cardId: "card-secrets-use-one",
  title: "Decision",
  body: "Use release-key with deploy.sh",
  approval: true as const,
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
      const now = answersFirst.shift() ?? answer;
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
  const client = new ApnsClient({ ...authorities, timeoutMs: 200 });
  const forgotten: string[] = [];
  const clock = { now: 5_000_000 };
  const waits: { at: number; run: () => void }[] = [];
  let waited: (() => void) | undefined;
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
    later: (run, ms) => {
      waits.push({ at: clock.now + ms, run });
      waited?.();
    },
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
  return { pushes, client, forgotten, clock, waits, quiet, nextWait };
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

  // Kun's design pass, row 19 (approved by the captain): each phone picks which cards it is pushed.
  it("goes for every card and reply once the phone chose Every card", async () => {
    const phone = { ...direct(), cards: "every" as const };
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
      received = [];
      const { pushes, client, forgotten, waits } = sender(() => [phone]);
      pushes.send(NOTICE);
      await pushes.settled();
      client.close();
      expect(forgotten).toEqual([phone.token]);
      // The approved plan for incident alerts: a dead address is not tried again.
      expect(received).toHaveLength(1);
      expect(waits).toEqual([]);
    }
  });

  // A secret approval's push goes once, as it did before priority cards were tried again.
  it("holds a phone's approvals for a minute after Apple answers 429, tries none again, and does not forget it", async () => {
    answer = { status: 429, reason: "TooManyRequests" };
    const problems: string[] = [];
    const { pushes, client, forgotten, clock, waits } = sender(() => [direct()], problems);
    pushes.send(APPROVAL);
    await pushes.settled();
    pushes.send({ ...APPROVAL, cardId: "card-secrets-use-two" });
    await pushes.settled();
    expect(received).toHaveLength(1);
    clock.now += 61_000;
    pushes.send({ ...APPROVAL, cardId: "card-secrets-use-three" });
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
  // fork's phone muted its priority cards, approvals and withdrawals for a minute.
  it("keeps going to Apple while a relay 503 holds the relay's phones for its minute", async () => {
    const phone = direct(true);
    const relayPhone = {
      token: "9a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9",
      environment: "production" as const,
      grant: `1797811200.${randomBytes(32).toString("base64url")}`,
      key: randomBytes(32).toString("base64url"),
    };
    const relayPosts: string[] = [];
    const client = new ApnsClient({ ...authorities, timeoutMs: 200 });
    const problems: string[] = [];
    const held: number[] = [];
    let now = 5_000_000;
    const pushes = new PhonePushes({
      targets: () => [
        { deviceId: "relay-phone", registration: relayPhone },
        { deviceId: "fork-phone", registration: phone },
      ],
      forget: () => {
        throw new Error("a 503 forgets nothing");
      },
      direct: (request) => client.send(key, request),
      relay: "https://relay.test/v1/push",
      fetch: (async (url: string | URL | Request) => {
        relayPosts.push(String(url));
        return new Response(null, { status: 503 });
      }) as typeof fetch,
      now: () => now,
      later: (_run, ms) => held.push(ms),
      onProblem: (text) => problems.push(text),
    });

    pushes.send(NOTICE);
    await pushes.settled();
    now += 30_000;
    const second = { ...NOTICE, cardId: "card-launch-venue", title: "Book the launch venue" };
    pushes.send(second);
    pushes.send(APPROVAL);
    await pushes.settled();
    pushes.observe([]);
    await pushes.settled();
    client.close();

    expect(relayPosts).toEqual(["https://relay.test/v1/push"]);
    expect(problems).toEqual(["the push relay refused a card push with 503"]);
    const alerts = received.filter((post) => post.headers["apns-push-type"] === "alert");
    expect(
      alerts.map((post) => openAsThePhone(phone.key, JSON.parse(post.body).sealed).cardId).sort(),
    ).toEqual([NOTICE.cardId, second.cardId, APPROVAL.cardId].sort());
    // The fork's phone's first withdrawal goes at once, waiting for nothing.
    expect(held).toEqual([]);
    const withdrawals = received.filter((post) => post.headers["apns-push-type"] === "background");
    expect(withdrawals).toHaveLength(1);
    const withdrawal = phonePushWithdrawalSchema.parse(
      openAsThePhone(phone.key, JSON.parse(withdrawals[0]?.body ?? "").sealed),
    );
    expect(withdrawal.cards.map((card) => card.cardId).sort()).toEqual(
      [NOTICE.cardId, second.cardId, APPROVAL.cardId].sort(),
    );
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
    priority: PRIORITY_CARD_BAND,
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
    const phone = direct(true);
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
    const phone = direct();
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
      const phone = direct();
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
    const phone = direct();
    for (const handed of [
      { ...phone, token: "0".repeat(64) },
      { ...phone, key: direct().key },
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
    const phone = direct();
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
      const { pushes, client, clock, waits } = sender(() => [direct()], problems);
      pushes.send(NOTICE);
      await pushes.settled();
      expect(received).toHaveLength(1);
      expect(waits).toEqual([]);
      expect(problems).toEqual([
        `Apple refused a card push with ${refusal.status}${refusal.reason ? ` ${refusal.reason}` : ""}`,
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
