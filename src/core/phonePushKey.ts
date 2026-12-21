import { createPrivateKey, randomUUID } from "node:crypto";
import * as m from "@shared/i18n/messages.generated";
import type { PhonePushKeySet, PhonePushKeyView } from "@shared/phonePushKey";
import type { SecretConsumer } from "@shared/secrets";
import type { ApnsClient, ApnsKey, ApnsOutcome, ApnsRequest } from "./apnsClient";
import type { IntegrationKeys } from "./integrations/secrets";
import type { SecretBroker } from "./secrets/brokers";
import { canonical, sha256 } from "./secrets/custody";
import type { SettingsStore } from "./storage/settingsStore";

/**
 * The Apple push key behind direct phone pushes (docs/phone-push.md, "Direct
 * pushes"): kept in Secrets as one hidden entry of the `phone-push` consumer,
 * a JSON of the `.p8` text, its key id and the team id, and spent only
 * through this broker, which signs a token with it inside Secrets and posts
 * to Apple's own address. Adding the key in Settings is the person's consent
 * to that use, as signing in is to a sign-in's, so a push asks nothing; the
 * key never leaves Secrets.
 */

export const PHONE_PUSH_BROKER = "phone-push";
const PHONE_PUSH_CONSUMER = "phone-push" satisfies SecretConsumer;

/** The key text is not one Apple's push service takes; the form tells the person to paste it again. */
export class UnreadablePhonePushKey extends Error {
  constructor() {
    // i18n-exempt: never shown; `phonePushKeyChannels` turns it into the typed `refused` answer
    super("that is not an Apple push key");
  }
}

export type PhonePushKeysDeps = {
  secrets: Pick<
    IntegrationKeys,
    "shown" | "keepHidden" | "forgetHidden" | "registerBroker" | "use"
  >;
  settings: Pick<SettingsStore, "getPhonePushKey" | "readPhonePushKeys" | "setPhonePushKey">;
  apns: Pick<ApnsClient, "send">;
};

export type PhonePushKeys = {
  /** Whether a key is kept; false on a computer without Secrets. */
  has(): boolean;
  view(): PhonePushKeyView;
  set(key: PhonePushKeySet): Promise<void>;
  remove(): Promise<void>;
  /** One push to Apple with the kept key; never throws. */
  send(request: ApnsRequest): Promise<ApnsOutcome>;
};

/**
 * The key's `.p8` text with its lines rebuilt: a single-line field keeps the
 * base64 body without its line breaks, which Node's PEM reader refuses.
 */
export function normalisedP8(text: string): string {
  const body = text
    .replace(/-----[A-Z ]+-----/g, "")
    .replace(/\s+/g, "")
    .replace(/\\n/g, "");
  const lines = body.match(/.{1,64}/g) ?? [];
  return `-----BEGIN PRIVATE KEY-----\n${lines.join("\n")}\n-----END PRIVATE KEY-----\n`;
}

/** The saved key text, or why it cannot sign; the form only checks the text's shape, so a person's own Keep can meet this. */
function parsedKey(key: PhonePushKeySet): ApnsKey {
  const p8 = normalisedP8(key.p8);
  const parsed = createPrivateKey(p8);
  // Apple issues push keys on P-256 alone, and a token signed with another curve is refused only at the first push.
  if (parsed.asymmetricKeyType !== "ec" || parsed.asymmetricKeyDetails?.namedCurve !== "prime256v1")
    throw new Error("not P-256");
  return { p8, keyId: key.keyId, teamId: key.teamId };
}

export function phonePushKeys(deps: PhonePushKeysDeps): PhonePushKeys {
  const pending = new Map<string, ApnsRequest>();
  deps.secrets.registerBroker(broker(deps, pending));
  return {
    has: () => deps.secrets.shown() && Boolean(deps.settings.getPhonePushKey()),
    view: () => ({
      available: deps.secrets.shown(),
      kept: deps.secrets.shown() && Boolean(deps.settings.getPhonePushKey()),
    }),
    async set(key) {
      const valid = (() => {
        try {
          return parsedKey(key);
        } catch {
          throw new UnreadablePhonePushKey();
        }
      })();
      const ref = await deps.secrets.keepHidden({
        label: m.settingsPushKeyEntryLabel(),
        value: Buffer.from(JSON.stringify(valid), "utf8"),
        consumer: PHONE_PUSH_CONSUMER,
      });
      if (!ref) throw new Error(m.settingsPushKeyNotKept());
      const replaced = deps.settings.getPhonePushKey();
      deps.settings.setPhonePushKey(ref);
      if (replaced && replaced !== ref)
        await deps.secrets.forgetHidden(replaced).catch(() => false);
    },
    async remove() {
      const ref = deps.settings.getPhonePushKey();
      if (!ref) return;
      deps.settings.setPhonePushKey(undefined);
      await deps.secrets.forgetHidden(ref).catch(() => false);
    },
    async send(request) {
      if (!deps.secrets.shown() || !deps.settings.getPhonePushKey()) return { failed: "no-key" };
      const call = randomUUID();
      pending.set(call, request);
      try {
        const used = await deps.secrets.use({
          id: call,
          reason: m.settingsPushKeyUseOperation(),
          broker: PHONE_PUSH_BROKER,
          input: { call },
        });
        if (used.state !== "completed" || !isOutcome(used.result)) return { failed: "key-unread" };
        return used.result;
      } finally {
        pending.delete(call);
      }
    },
  };
}

function isOutcome(value: unknown): value is ApnsOutcome {
  if (!value || typeof value !== "object") return false;
  const outcome = value as { status?: unknown; failed?: unknown };
  return typeof outcome.status === "number" || typeof outcome.failed === "string";
}

/**
 * One post to Apple with the kept key, its value applied inside Secrets. It
 * binds the phone's address and the push's kind; the journal keeps only
 * their digest, never the sealed words.
 */
function broker(deps: PhonePushKeysDeps, pending: Map<string, ApnsRequest>): SecretBroker {
  return {
    id: PHONE_PUSH_BROKER,
    signIn: true,
    keeps: { consumer: PHONE_PUSH_CONSUMER, named: () => deps.settings.readPhonePushKeys() },
    async prepare(input) {
      const asked = input && typeof input === "object" && !Array.isArray(input) ? input : undefined;
      const call = asked?.call;
      const request = typeof call === "string" ? pending.get(call) : undefined;
      const ref = deps.settings.getPhonePushKey();
      if (!request || !ref) return undefined;
      return {
        facts: {
          broker: PHONE_PUSH_BROKER,
          label: m.settingsPushKeyHeading(),
          destination: `https://api${request.environment === "development" ? ".sandbox" : ""}.push.apple.com`,
          operation: m.settingsPushKeyUseOperation(),
          inputDigest: sha256(
            canonical({ token: request.token, pushType: request.pushType, topic: request.topic }),
          ),
          read: false,
          result: m.settingsPushKeyUseResult(),
          secrets: { key: ref },
        },
        async run(values) {
          const value = values.key;
          // i18n-exempt: never shown; a failed run ends the use, and the push logs its own line.
          if (!value) throw new Error("Credential unavailable.");
          return deps.apns.send(JSON.parse(value.toString("utf8")) as ApnsKey, request);
        },
      };
    },
  };
}

/**
 * The key's channels, which the dispatcher spreads into its table: write-only,
 * as the Gemini key is, and an unreadable key answers `refused` with the view.
 * They live beside the key, not in upstream's dispatcher, so the fork's
 * feature leaves that file at upstream's length (FORK.md).
 */
export function phonePushKeyChannels(services: {
  phonePushKeys: Pick<PhonePushKeys, "view" | "set" | "remove">;
}) {
  return {
    "inf:devices:push-key": () => services.phonePushKeys.view(),
    "inf:devices:push-key:set": async (key: PhonePushKeySet) => {
      try {
        await services.phonePushKeys.set(key);
      } catch (error) {
        if (error instanceof UnreadablePhonePushKey)
          return { ...services.phonePushKeys.view(), refused: true as const };
        throw error;
      }
      return services.phonePushKeys.view();
    },
    "inf:devices:push-key:remove": async () => {
      await services.phonePushKeys.remove();
      return services.phonePushKeys.view();
    },
  };
}
