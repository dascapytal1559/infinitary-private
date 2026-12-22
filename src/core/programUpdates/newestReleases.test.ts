import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { NewestReleases, newestReleaseUrl } from "./newestReleases";

/**
 * The captain's ask: "if any of the provider models or harnesses updated ...
 * we get an update notice", with the saved answer that a notice shows
 * whenever a newer release exists, each computer reading each program's
 * newest release at most every 4 hours.
 *
 * Each answer below is the source's own, read on 2026-12-22: Claude Code's
 * channel file is plain text, Antigravity CLI's manifest and the npm
 * registry's latest `@openai/codex` are JSON.
 */
const CLAUDE_LATEST = "2.1.355\n";
const AGY_MANIFEST = JSON.stringify({
  version: "1.6.2",
  url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.2-5702762789470208/darwin-arm/cli_mac_arm64.tar.gz",
  sha512:
    "3acd4381990493ae9380b7870e76602c85d28abe00c6335b3b09be1aaf12dcbeb784ceddea4d2ad3c98f2a4b3c7eefccf0e880c9235a5aeec7b89ab643630ec0",
});
const CODEX_LATEST = JSON.stringify({
  name: "@openai/codex",
  version: "0.179.0",
  license: "Apache-2.0",
  bin: { codex: "bin/codex.js" },
});

const HOURS = 60 * 60 * 1000;

function answering(bodies: Record<string, string | number>) {
  const asked: string[] = [];
  const fetch = async (url: string) => {
    asked.push(url);
    const body = bodies[url];
    if (typeof body === "number") return new Response("", { status: body });
    if (body === undefined) throw new TypeError("fetch failed");
    return new Response(body, { status: 200 });
  };
  return { asked, fetch };
}

describe("where each program's newest release is read", () => {
  it("reads Claude Code's channel the person chose, and agy's manifest for this platform", () => {
    const home = scratchDir("program-releases-home-");
    expect(newestReleaseUrl("claude-code", { env: { HOME: home } })).toBe(
      "https://downloads.claude.ai/claude-code-releases/latest",
    );
    mkdirSync(join(home, ".claude"));
    writeFileSync(
      join(home, ".claude", "settings.json"),
      JSON.stringify({ autoUpdatesChannel: "stable" }),
    );
    expect(newestReleaseUrl("claude-code", { env: { HOME: home } })).toBe(
      "https://downloads.claude.ai/claude-code-releases/stable",
    );
    expect(newestReleaseUrl("antigravity-cli", { platform: "win32", arch: "x64" })).toBe(
      "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/windows_amd64.json",
    );
    expect(newestReleaseUrl("antigravity-cli", { platform: "darwin", arch: "arm64" })).toBe(
      "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/darwin_arm64.json",
    );
    expect(newestReleaseUrl("codex-cli", {})).toBe(
      "https://registry.npmjs.org/@openai%2fcodex/latest",
    );
  });
});

describe("NewestReleases", () => {
  const origin = "http://127.0.0.1:4100";
  const env = { HOME: "/nowhere" };
  const urls = {
    claude: `${origin}/claude-code-releases/latest`,
    agy: `${origin}/manifests/darwin_arm64.json`,
    codex: `${origin}/@openai%2fcodex/latest`,
  };

  it("names the version each source's own answer gives", async () => {
    const { fetch } = answering({
      [urls.claude]: CLAUDE_LATEST,
      [urls.agy]: AGY_MANIFEST,
      [urls.codex]: CODEX_LATEST,
    });
    const releases = new NewestReleases({ origin, fetch, env, platform: "darwin", arch: "arm64" });
    expect(await releases.newest("claude-code")).toBe("2.1.355");
    expect(await releases.newest("antigravity-cli")).toBe("1.6.2");
    expect(await releases.newest("codex-cli")).toBe("0.179.0");
  });

  it("reads a source at most every 4 hours, and keeps its last answer through a failed read", async () => {
    let now = Date.parse("2026-12-22T09:00:00Z");
    const bodies: Record<string, string | number> = { [urls.claude]: CLAUDE_LATEST };
    const { asked, fetch } = answering(bodies);
    const releases = new NewestReleases({ origin, fetch, env, now: () => now });
    expect(await releases.newest("claude-code")).toBe("2.1.355");
    now += 4 * HOURS - 1;
    expect(await releases.newest("claude-code")).toBe("2.1.355");
    expect(asked).toHaveLength(1);
    now += 1;
    bodies[urls.claude] = 503;
    expect(await releases.newest("claude-code")).toBe("2.1.355");
    expect(asked).toHaveLength(2);
    now += 4 * HOURS;
    bodies[urls.claude] = "2.1.360\n";
    expect(await releases.newest("claude-code")).toBe("2.1.360");
    expect(asked).toHaveLength(3);
  });
});
