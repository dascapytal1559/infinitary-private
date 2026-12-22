import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NEWEST_READ_MS, type ProgramId } from "@shared/programUpdates";
import { hostPlatform } from "../platform";
import { versionIn } from "./programsHere";

/**
 * The newest release of each program, read from the place its own updater
 * reads it (docs/architecture.md section 1, "Outbound network"):
 * - Claude Code: its release channel's file, `stable` or `latest` as the
 *   person's own Claude settings choose (`autoUpdatesChannel`).
 * - Antigravity CLI: its updater's manifest for this platform.
 * - Codex CLI: the npm registry's latest `@openai/codex`.
 * Each is read at most every `NEWEST_READ_MS`; a read that fails keeps the
 * last answer and is tried again on the next read after the same wait.
 */

const ORIGINS: Record<ProgramId, string> = {
  "claude-code": "https://downloads.claude.ai",
  "antigravity-cli": "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app",
  "codex-cli": "https://registry.npmjs.org",
};

/** A source that does not answer in this long has failed this read. */
const READ_TIMEOUT_MS = 15_000;

export type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

export type NewestReleasesOptions = {
  /** One origin standing in for all three (`INFINITARY_PROGRAM_RELEASES_URL`). */
  origin?: string;
  fetch?: Fetch;
  now?: () => number;
  platform?: NodeJS.Platform;
  arch?: string;
  env?: NodeJS.ProcessEnv;
};

/** Claude Code's channel as `claude update` reads it: `stable` only when the person chose it. */
export function claudeChannel(env: NodeJS.ProcessEnv): "stable" | "latest" {
  const folder = env.CLAUDE_CONFIG_DIR?.trim() || (env.HOME ? join(env.HOME, ".claude") : "");
  if (!folder) return "latest";
  try {
    const settings = JSON.parse(readFileSync(join(folder, "settings.json"), "utf8")) as unknown;
    if (
      typeof settings === "object" &&
      settings !== null &&
      (settings as { autoUpdatesChannel?: unknown }).autoUpdatesChannel === "stable"
    )
      return "stable";
  } catch {
    // No settings file, or one that is not JSON: Claude Code reads it as its default channel.
  }
  return "latest";
}

/** agy's own name for a platform and processor, as its manifests are named. */
export function agyManifestName(platform: NodeJS.Platform, arch: string): string | undefined {
  const os = platform === "win32" ? "windows" : platform === "darwin" ? "darwin" : "linux";
  const cpu = arch === "arm64" ? "arm64" : arch === "x64" ? "amd64" : undefined;
  if (!cpu || (platform !== "win32" && platform !== "darwin" && platform !== "linux"))
    return undefined;
  return `${os}_${cpu}`;
}

/** Where the newest release of `program` is read, or nothing on a platform it ships none for. */
export function newestReleaseUrl(
  program: ProgramId,
  options: Pick<NewestReleasesOptions, "origin" | "platform" | "arch" | "env">,
): string | undefined {
  const origin = (options.origin ?? ORIGINS[program]).replace(/\/+$/, "");
  if (program === "claude-code")
    return `${origin}/claude-code-releases/${claudeChannel(options.env ?? process.env)}`;
  if (program === "codex-cli") return `${origin}/@openai%2fcodex/latest`;
  const name = agyManifestName(options.platform ?? hostPlatform(), options.arch ?? process.arch);
  return name ? `${origin}/manifests/${name}.json` : undefined;
}

/** The version a source's answer names: Claude's is plain text, the other two JSON with `version`. */
export function newestIn(program: ProgramId, body: string): string | undefined {
  if (program === "claude-code") return versionIn(body.trim().split("\n")[0] ?? "");
  try {
    const parsed = JSON.parse(body) as { version?: unknown };
    return typeof parsed.version === "string" ? versionIn(parsed.version) : undefined;
  } catch {
    return undefined;
  }
}

export class NewestReleases {
  private readonly kept = new Map<string, { at: number; version?: string }>();
  private readonly reading = new Map<string, Promise<string | undefined>>();

  constructor(private readonly options: NewestReleasesOptions = {}) {}

  /** The newest release of `program`, read again only once `NEWEST_READ_MS` has passed. */
  async newest(program: ProgramId): Promise<string | undefined> {
    const url = newestReleaseUrl(program, this.options);
    if (!url) return undefined;
    const now = (this.options.now ?? Date.now)();
    const kept = this.kept.get(url);
    if (kept && now - kept.at < NEWEST_READ_MS) return kept.version;
    const running = this.reading.get(url);
    if (running) return running;
    const read = this.read(program, url).then((version) => {
      this.kept.set(url, { at: now, version: version ?? kept?.version });
      this.reading.delete(url);
      return version ?? kept?.version;
    });
    this.reading.set(url, read);
    return read;
  }

  private async read(program: ProgramId, url: string): Promise<string | undefined> {
    try {
      const response = await (this.options.fetch ?? fetch)(url, {
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      });
      if (!response.ok) return undefined;
      return newestIn(program, await response.text());
    } catch {
      return undefined;
    }
  }
}
