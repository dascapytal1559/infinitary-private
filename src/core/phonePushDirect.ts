import { randomUUID } from "node:crypto";
import {
  type PhonePushTarget,
  phonePushRelayRequestSchema,
  phoneWithdrawRelay,
} from "@shared/phonePush";
import { APNS_UNANSWERED, type ApnsOutcome, type ApnsRequest } from "./apnsClient";

/**
 * The fork's transport for card pushes (docs/phone-push.md, "Direct pushes"):
 * a `fetch` the push sender posts through as it posts to the relay. While
 * the computer keeps an Apple push key, it posts an iPhone's push straight
 * to Apple, signed with that key, for the fork's own app, and answers the
 * sender in the relay's words; a push to an address Apple says is another
 * app's, from then on, an Android phone's push, and every push while no key
 * is kept, goes on to the relay unchanged. So the fork's phone registers
 * like any phone, and the sender stays upstream's.
 */

/**
 * Names a priority card's push for this transport (`PhonePushes.post`),
 * which tries it again until Apple answers; it never reaches the relay.
 */
export const PRIORITY_PUSH_HEADER = "infinitary-priority-push";

/**
 * The topic of a direct push: the fork's iPhone app's bundle id, which
 * `fork/release-phone.sh` gives its build. Apple takes a push for it only
 * from the team that owns that id, signed with that team's key.
 */
export const DIRECT_PUSH_TOPIC = "capytal.phoneapps.infinitary";

/**
 * The gaps between the tries of a priority card's push Apple did not answer:
 * from the first gap each doubles, up to the longest, so a dropped
 * connection costs seconds and a long outage only a few tries.
 */
const RETRY_FIRST_GAP_MS = 5_000;
const RETRY_LONGEST_GAP_MS = 5 * 60_000;

/** How long Apple keeps an undelivered alert for a phone that is off or out of reach. */
const ALERT_KEEP_MS = 60 * 60_000;

/** How long a post passed on to the relay may take, as the sender's own (`POST_TIMEOUT_MS`). */
const RELAY_POST_TIMEOUT_MS = 10_000;

/**
 * Apple's refusals that say the address is not the fork's app's: another
 * app's address, or one for the other environment. Such a push is a relay
 * phone's, and the relay answers for it.
 */
const NOT_THIS_APP: ReadonlySet<string> = new Set(["DeviceTokenNotForTopic", "BadDeviceToken"]);

/** A push Apple did not take with an answer the relay has no word for; the sender logs its name. */
class AppleDidNotAnswer extends Error {
  override name = "AppleDidNotAnswer";
}

export type DirectPushFetchOptions = {
  /** The sender's relay address (`PhonePushesOptions.relay`): its push and withdraw requests are the ones read. */
  relay: string;
  /** The kept Apple push key (`PhonePushKeys`). */
  appleKey: { has: () => boolean; send: (request: ApnsRequest) => Promise<ApnsOutcome> };
  /** The phones pushed to now (`DevicePairing.pushTargets`). */
  targets: () => PhonePushTarget[];
  /** Whether a priority card's push is still worth trying (`PhonePushes.wanted`). */
  wanted: (push: string) => boolean;
  /** Where a push goes on to the relay. */
  fetch?: typeof fetch;
  now?: () => number;
  /** Runs `run` after `ms`: a priority card's next try. */
  later?: (run: () => void, ms: number) => void;
  /** One line for what Apple refused or did not answer; it never carries a card's words. */
  onProblem: (text: string) => void;
};

export function directPushFetch(options: DirectPushFetchOptions): typeof fetch {
  const relayFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const later =
    options.later ??
    ((run, ms) => {
      setTimeout(run, ms).unref?.();
    });
  const withdrawUrl = phoneWithdrawRelay(options.relay);
  const keyOf = (token: string, grant: string) =>
    options
      .targets()
      .find((target) => target.registration.token === token && target.registration.grant === grant)
      ?.registration.key;
  // A relay phone's address stays another app's, so after Apple says so once, its pushes skip
  // Apple and wait on no refusal, outage or retry of Apple's.
  const relayAddresses = new Set<string>();
  const addressOf = (token: string, environment: string) => `${environment}:${token}`;

  const direct = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    const priority = headers.get(PRIORITY_PUSH_HEADER) ?? undefined;
    headers.delete(PRIORITY_PUSH_HEADER);
    const signal = init?.signal ?? undefined;
    const toRelay = () =>
      relayFetch(input, {
        ...init,
        headers,
        // A priority push comes with no time limit of its own, since its tries here may last an hour.
        signal: priority
          ? AbortSignal.any([
              AbortSignal.timeout(RELAY_POST_TIMEOUT_MS),
              ...(signal ? [signal] : []),
            ])
          : signal,
      });
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const withdrawal = url === withdrawUrl;
    if ((url !== options.relay && !withdrawal) || !options.appleKey.has()) return toRelay();
    // i18n-exempt: names the push in a log line for whoever reads the computer's logs, as the sender's do
    const what = withdrawal ? "a withdrawal" : "a card push";
    const passOn = async () => {
      const relayed = await toRelay();
      if (relayed.status !== 503) return relayed;
      // The relay's 503 would hold every phone's pushes, the fork's phone's too, which never
      // need the relay: it holds this phone alone, as a 429 does.
      // i18n-exempt: a log line for whoever reads the computer's logs
      options.onProblem(`the push relay refused ${what} with 503`);
      return new Response(null, { status: 429 });
    };
    const parsed = phonePushRelayRequestSchema.safeParse(
      typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    );
    if (
      !parsed.success ||
      parsed.data.service !== "apns" ||
      relayAddresses.has(addressOf(parsed.data.token, parsed.data.environment))
    )
      return passOn();
    const { token, environment, grant, sealed } = parsed.data;
    const expiresAt = now() + ALERT_KEEP_MS;
    // Every try carries the first try's sealed text, which only the key it was sealed under opens.
    const sealedFor = priority ? keyOf(token, grant) : undefined;
    const id = priority ? randomUUID() : undefined;
    let gap = RETRY_FIRST_GAP_MS;
    for (;;) {
      signal?.throwIfAborted();
      const outcome = await options.appleKey.send({
        token,
        environment,
        topic: DIRECT_PUSH_TOPIC,
        pushType: withdrawal ? "background" : "alert",
        body: directPayload(sealed, withdrawal, priority !== undefined),
        expiration: withdrawal ? 0 : Math.floor(expiresAt / 1000),
        ...(id ? { id } : {}),
      });
      signal?.throwIfAborted();
      if (!("failed" in outcome)) {
        const { status, reason } = outcome;
        if (status === 200) return new Response(null, { status: 204 });
        if (status === 400 && reason !== undefined && NOT_THIS_APP.has(reason)) {
          relayAddresses.add(addressOf(token, environment));
          return passOn();
        }
        // i18n-exempt: a log line for whoever reads the computer's logs
        options.onProblem(`Apple refused ${what} with ${status}${reason ? ` ${reason}` : ""}`);
        // In the relay's words: 410 forgets the registration, and 429 holds that phone's pushes for a minute.
        if (status === 410) return new Response(null, { status: 410 });
        if (status === 429 || status >= 500 || status === 403)
          return new Response(null, { status: 429 });
        return new Response(null, { status: 502 });
      }
      const unanswered = APNS_UNANSWERED.has(outcome.failed);
      // i18n-exempt: a log line for whoever reads the computer's logs
      const came = unanswered ? "got no answer from Apple" : "did not reach Apple";
      options.onProblem(`${what} ${came}: ${outcome.failed}`);
      if (!unanswered || priority === undefined) throw new AppleDidNotAnswer(outcome.failed);
      await new Promise<void>((resolve) => later(resolve, gap));
      gap = Math.min(gap * 2, RETRY_LONGEST_GAP_MS);
      signal?.throwIfAborted();
      if (
        !options.wanted(priority) ||
        now() >= expiresAt ||
        sealedFor === undefined ||
        keyOf(token, grant) !== sealedFor
      )
        throw new AppleDidNotAnswer(outcome.failed);
    }
  };
  return direct as typeof fetch;
}

/**
 * What Apple delivers for a card push or a withdrawal: the words the relay
 * wraps around the sealed text (docs/phone-push.md, "What the relay
 * receives"), with the alert's interruption level: a priority card's is
 * time-sensitive, which a Focus may let through, and every other card's is
 * active, which Sleep and Do Not Disturb hold silently.
 */
export function directPayload(sealed: string, withdrawal: boolean, timeSensitive: boolean): string {
  return JSON.stringify(
    withdrawal
      ? { aps: { "content-available": 1 }, sealed }
      : {
          aps: {
            // i18n-exempt: the relay's own fallback words, replaced once the phone opens the sealed text
            alert: { body: "A card is ready" },
            sound: "default",
            "mutable-content": 1,
            "interruption-level": timeSensitive ? "time-sensitive" : "active",
          },
          sealed,
        },
  );
}
