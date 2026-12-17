import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { claudeArtifactGate } from "../claude/claudeClientTools";
import { crewArtifacts } from "../orchestrator/crewArtifacts";
import { CrewTurn } from "../orchestrator/crewTurn";
import { appPathsFor } from "../paths";
import { AccountVault } from "../pi/accountVault";
import type { AccountBackend } from "./accountBackend";
import { ArtifactAccount, type ArtifactAccountRow } from "./artifactAccount";

// The captain's carve-out on SCR-386's card: Claude artifacts publish from one
// saved account, "claude artifact on account1", and from no other.
const MAIN = "acct_main";
const SECOND = "acct_second";

const row = (over: Partial<ArtifactAccountRow> = {}): ArtifactAccountRow => ({
  label: "Main",
  enabled: true,
  connected: true,
  spent: false,
  ...over,
});

function gateFor(
  rows: Record<string, ArtifactAccountRow | undefined>,
  options: { allows?: boolean; saved?: string | undefined } = {},
) {
  const artifacts = new ArtifactAccount({
    saved: () => ("saved" in options ? options.saved : MAIN),
    account: (id) => rows[id],
    allowsTask: () => options.allows ?? true,
  });
  const lines: string[] = [];
  const turn = new CrewTurn("idle");
  turn.begin([1]);
  const sessions = new Map<string, ReturnType<typeof crewArtifacts>["artifactGate"]>();
  const open = (accountId: string) =>
    crewArtifacts(
      {
        artifactAccount: artifacts,
        inbox: { enqueue: (_task: string, body: unknown) => lines.push(String(body)) },
      } as never,
      { id: "t1", turn },
      { machineId: "local" },
      { backend: "claude", accountId },
    ).artifactGate;
  const hook = (accountId: string) => {
    if (!sessions.has(accountId)) sessions.set(accountId, open(accountId));
    const gate = sessions.get(accountId);
    return claudeArtifactGate(gate ?? (() => ({ allow: true })))(
      { hook_event_name: "PreToolUse", tool_name: "Artifact", tool_input: {} } as never,
      undefined,
      { signal: new AbortController().signal },
    );
  };
  return { artifacts, hook, turn, lines };
}

const denied = (out: unknown) =>
  (out as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput
    ?.permissionDecision === "deny";
const reason = (out: unknown) =>
  (out as { hookSpecificOutput: { permissionDecisionReason: string } }).hookSpecificOutput
    .permissionDecisionReason;

describe("Artifact on the saved account", () => {
  it("runs a call on the saved account", async () => {
    const { hook, turn } = gateFor({ [MAIN]: row(), [SECOND]: row({ label: "Second" }) });
    expect(await hook(MAIN)).toEqual({});
    expect(turn.takeAccountSwitch()).toBeUndefined();
  });

  it("publishes nothing from another account and moves the task to the saved one after the turn", async () => {
    const { hook, turn, lines, artifacts } = gateFor({
      [MAIN]: row(),
      [SECOND]: row({ label: "Second" }),
    });
    const out = await hook(SECOND);
    expect(denied(out)).toBe(true);
    expect(reason(out)).toContain("publish only from Main");
    expect(turn.takeAccountSwitch()).toEqual({
      providerId: CLAUDE_PROVIDER_ID,
      fallbackAccountId: MAIN,
    });
    expect(lines).toHaveLength(1);
    expect(artifacts.holds("t1")).toBe(true);
    // A second call in the same turn queues no second move.
    expect(denied(await hook(SECOND))).toBe(true);
    expect(turn.takeAccountSwitch()).toBeUndefined();
    expect(lines).toHaveLength(1);
  });

  it("holds a task waiting on a used-up saved account, to its reset", async () => {
    const { hook, turn, artifacts } = gateFor({
      [MAIN]: row({ spent: true }),
      [SECOND]: row({ label: "Second" }),
    });
    const out = await hook(SECOND);
    expect(denied(out)).toBe(true);
    expect(reason(out)).toContain("never handing it to another account");
    expect(turn.takeAccountSwitch()?.fallbackAccountId).toBe(MAIN);
    expect(artifacts.holds("t1")).toBe(true);
  });

  it("refuses with the reason when the saved account is signed out, and moves nothing", async () => {
    const { hook, turn } = gateFor({ [MAIN]: row({ connected: false }) });
    const out = await hook(SECOND);
    expect(denied(out)).toBe(true);
    expect(reason(out)).toContain("Main is signed out");
    expect(turn.takeAccountSwitch()).toBeUndefined();
  });

  it.each([
    ["removed", { [MAIN]: undefined }, {}, "it has been removed"],
    ["paused", { [MAIN]: row({ enabled: false }) }, {}, "Main is paused"],
    ["not used on the project", { [MAIN]: row() }, { allows: false }, "not used on this project"],
    ["saved nowhere", {}, { saved: undefined }, "no Claude account is saved"],
  ] as const)(
    "refuses with the reason when the saved account is %s",
    async (_name, rows, options, words) => {
      const { hook, turn } = gateFor({ ...rows }, options);
      for (const on of [MAIN, SECOND]) {
        const out = await hook(on);
        expect(denied(out)).toBe(true);
        expect(reason(out)).toContain(words);
      }
      expect(turn.takeAccountSwitch()).toBeUndefined();
    },
  );
});

describe("the saved account in the vault", () => {
  const claude = (id: string, label: string) => ({
    id,
    providerId: CLAUDE_PROVIDER_ID,
    kind: "subscription_oauth",
    label,
    enabled: true,
    createdAt: 1000,
  });
  const backend = (): AccountBackend => ({
    id: "claude",
    authTypes: () => ["oauth"],
    login: async () => {},
    logout: async () => undefined,
    status: async () => ({ connected: true }),
    health: async () => ({ state: "healthy" }),
    renew: async () => ({ outcome: "unchanged" }),
    binding: () => ({ via: "default-login" }),
  });
  const vaultOf = (accounts: object[], artifactAccount?: string) => {
    const paths = appPathsFor(scratchDir("infinitary-artifact-account-"));
    mkdirSync(paths.accountsDir, { recursive: true, mode: 0o700 });
    writeFileSync(
      join(paths.accountsDir, "registry.json"),
      JSON.stringify({
        version: 1,
        accounts,
        pins: {},
        ...(artifactAccount ? { artifactAccount } : {}),
      }),
    );
    return { paths, vault: AccountVault.create(paths, { backends: [backend()] }) };
  };

  it("saves the first Claude account once, by its id, and keeps it across a restart", () => {
    const { paths, vault } = vaultOf([claude("acct_one", "One"), claude("acct_two", "Two")]);
    expect(vault.artifactAccount()).toBe("acct_one");
    expect(AccountVault.create(paths, { backends: [backend()] }).artifactAccount()).toBe(
      "acct_one",
    );
  });

  it("keeps the saved account when another account is removed", async () => {
    const { vault } = vaultOf([claude("acct_one", "One"), claude("acct_two", "Two")]);
    expect(vault.artifactAccount()).toBe("acct_one");
    await vault.remove("acct_two");
    expect(vault.artifactAccount()).toBe("acct_one");
  });

  it("keeps naming the saved account after it is removed, never taking the next one", async () => {
    const { vault } = vaultOf([claude("acct_one", "One"), claude("acct_two", "Two")]);
    expect(vault.artifactAccount()).toBe("acct_one");
    await vault.remove("acct_one");
    expect(vault.get("acct_one")).toBeUndefined();
    expect(vault.artifactAccount()).toBe("acct_one");
  });

  it("changes only when set to a Claude account", () => {
    const { vault } = vaultOf([claude("acct_one", "One"), claude("acct_two", "Two")]);
    vault.setArtifactAccount("acct_two");
    expect(vault.artifactAccount()).toBe("acct_two");
    expect(() => vault.setArtifactAccount("acct_missing")).toThrow();
  });
});
