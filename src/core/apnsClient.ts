import { createPrivateKey, sign } from "node:crypto";
import { type ClientHttp2Session, connect } from "node:http2";
import type { PhonePushEnvironment } from "@shared/phonePush";

/**
 * A direct push to Apple's push service (docs/phone-push.md, "Direct
 * pushes"): HTTP/2 with Node's own `http2`, authenticated by a token signed
 * with the push key its owner kept. The key stays inside the caller's
 * Secrets use; this module holds only the token it signs, in memory.
 */

/** What Apple needs of the key: its `.p8` text, its id and the team's. */
export type ApnsKey = { p8: string; keyId: string; teamId: string };

export type ApnsRequest = {
  /** The phone's push address, lowercase hexadecimal. */
  token: string;
  environment: PhonePushEnvironment;
  /** The app's bundle id. */
  topic: string;
  /** `alert` shows a notification; `background` wakes the app quietly (a withdrawal). */
  pushType: "alert" | "background";
  /** The JSON Apple delivers. */
  body: string;
  /** Seconds since 1970 after which Apple stops trying to deliver; 0 means once. */
  expiration: number;
};

/** What Apple answered: its status and the `reason` it names for a refusal, or why no answer came. */
export type ApnsOutcome = { status: number; reason?: string } | { failed: string };

export const APNS_AUTHORITY: Record<PhonePushEnvironment, string> = {
  production: "https://api.push.apple.com",
  development: "https://api.sandbox.push.apple.com",
};

/**
 * Apple refuses a token older than an hour and a new one more than once per
 * twenty minutes, so one is kept for forty minutes.
 */
const TOKEN_LIFE_MS = 40 * 60_000;
const TIMEOUT_MS = 10_000;
/** The most of Apple's answer read; its refusals are one short JSON line. */
const REPLY_LIMIT = 4096;

export type ApnsClientOptions = {
  /** Where each environment is reached; a test names a local server. */
  authorities?: Record<PhonePushEnvironment, string>;
  now?: () => number;
};

export class ApnsClient {
  private readonly authorities: Record<PhonePushEnvironment, string>;
  private readonly now: () => number;
  private readonly sessions = new Map<string, ClientHttp2Session>();
  private signed: { id: string; token: string; at: number } | undefined;

  constructor(options: ApnsClientOptions = {}) {
    this.authorities = options.authorities ?? APNS_AUTHORITY;
    this.now = options.now ?? Date.now;
  }

  /** Posts one push. It never throws; the outcome says what came of it. */
  async send(key: ApnsKey, request: ApnsRequest): Promise<ApnsOutcome> {
    let token: string;
    try {
      token = this.tokenFor(key);
    } catch {
      return { failed: "key" };
    }
    return new Promise<ApnsOutcome>((resolve) => {
      let settled = false;
      const done = (outcome: ApnsOutcome) => {
        if (settled) return;
        settled = true;
        resolve(outcome);
      };
      try {
        const session = this.sessionFor(request.environment);
        const stream = session.request({
          ":method": "POST",
          ":path": `/3/device/${request.token}`,
          // i18n-exempt: an HTTP header value, never shown
          authorization: `bearer ${token}`,
          "apns-topic": request.topic,
          "apns-push-type": request.pushType,
          "apns-priority": request.pushType === "background" ? "5" : "10",
          "apns-expiration": String(request.expiration),
          "content-type": "application/json",
        });
        stream.setTimeout(TIMEOUT_MS, () => {
          stream.close();
          done({ failed: "timeout" });
        });
        let status = 0;
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on("response", (headers) => {
          status = Number(headers[":status"]);
        });
        stream.on("data", (chunk: Buffer) => {
          if (size < REPLY_LIMIT) chunks.push(chunk);
          size += chunk.length;
        });
        stream.on("end", () => done({ status, ...reasonOf(Buffer.concat(chunks)) }));
        stream.on("error", () => done({ failed: "stream" }));
        stream.end(request.body);
      } catch {
        done({ failed: "connection" });
      }
    });
  }

  /** Closes the connections kept to Apple. */
  close(): void {
    for (const session of this.sessions.values()) session.close();
    this.sessions.clear();
  }

  /** The signed token for `key`, signed again only when its minutes are up or the key changed. */
  private tokenFor(key: ApnsKey): string {
    const id = `${key.teamId}.${key.keyId}`;
    const now = this.now();
    if (this.signed?.id === id && now - this.signed.at < TOKEN_LIFE_MS) return this.signed.token;
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const input = `${part({ alg: "ES256", kid: key.keyId })}.${part({
      iss: key.teamId,
      iat: Math.floor(now / 1000),
    })}`;
    // Apple takes the raw 64-byte r||s signature a JWT names, not Node's default DER.
    const signature = sign("sha256", Buffer.from(input), {
      key: createPrivateKey(key.p8),
      dsaEncoding: "ieee-p1363",
    }).toString("base64url");
    const token = `${input}.${signature}`;
    this.signed = { id, token, at: now };
    return token;
  }

  private sessionFor(environment: PhonePushEnvironment): ClientHttp2Session {
    const kept = this.sessions.get(environment);
    if (kept && !kept.closed && !kept.destroyed) return kept;
    const session = connect(this.authorities[environment]);
    // A dropped connection is made again by the next push; an idle one never holds the process.
    const forget = () => {
      if (this.sessions.get(environment) === session) this.sessions.delete(environment);
    };
    session.on("close", forget);
    session.on("error", forget);
    session.on("goaway", forget);
    session.unref();
    this.sessions.set(environment, session);
    return session;
  }
}

/** Apple's refusal names its `reason`; any other body says nothing worth keeping. */
function reasonOf(body: Buffer): { reason?: string } {
  if (body.length === 0) return {};
  try {
    const reason = (JSON.parse(body.toString("utf8")) as { reason?: unknown }).reason;
    return typeof reason === "string" ? { reason } : {};
  } catch {
    return {};
  }
}
