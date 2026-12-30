import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { GateAction, GateVerdict } from "@shared/actionGate";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { CrewGate } from "../antigravity/crewHooks";
import { AXI_KEY_ENV } from "../axi/names";
import { claudeActionGate } from "../claude/claudeActionGate";
import { gatePiCalls } from "../pi/piGate";
import type { TaskShell } from "../session/session";
import { actionKey } from "./actionOrder";
import { killBySearch } from "./killBySearch";

/**
 * The bug: on a computer the crew shares, a kill fed by a pgrep or ps search
 * ends other tasks' processes, so it is refused and says why. Commands sent to
 * a remote server or a virtual machine are not refused. The lines are
 * crewmates' own, with folders and names shortened; the last few of each list
 * are the same shapes written the shell's other ways.
 */
describe("a kill fed by a search", () => {
  it.each([
    [
      `for p in 62555 $(ps -axo pid=,ppid= | awk '$2==62691{print $1}'); do ps -o command= -p $p | grep -q "du -skx" && kill $p; done; sleep 1`,
      "kill $p",
    ],
    [
      `W=$(ps -axo pid,command | awk '/python3 -I watch2\\.py 1920 1$/{print $1}'); echo "old watcher $W"; grep -x "$W" pids && ps -o command= -p "$W" | grep -q 'watch2.py 1920' && kill "$W"`,
      'kill "$W"',
    ],
    [
      `P=$(ps -axo pid=,command= | awk -v p="$T/b/" '{pid=$1; sub(/^ *[0-9]+ /,"")} index($0,p)==1 {print pid}'); for p in \${=P}; do case $(ps -o command= -p $p) in *"$T/b/"*) kill $p ;; esac; done`,
      "kill $p",
    ],
    ["kill $(pgrep -f 'cat .*tmp/export.fifo')", "kill $(pgrep -f 'cat .*tmp/export.fifo')"],
    ["sudo -n kill -9 `pgrep node`; true", "sudo -n kill -9 `pgrep node`"],
    ["pgrep -f vite | xargs kill -9", "xargs kill -9"],
    [
      "ps aux | grep '[v]ite' | awk '{print $2}' | xargs -n 1 /bin/kill 2>/dev/null",
      "xargs -n 1 /bin/kill 2>/dev/null",
    ],
    ["pgrep vite | xargs -I{} sh -c 'echo {}; kill {}'", "xargs -I{} sh -c 'echo {}; kill {}'"],
    ["pgrep vite | while read -r p; do kill $p; done", "do kill $p"],
    ["read p < <(pgrep -n vite)\nkill $p", "kill $p"],
    ["pids=($(pgrep vite)) && kill ${pids[@]}", "kill ${pids[@]}"],
    ["pgrep -P 1 node | xargs kill", "xargs kill"],
    ["cat <<'EOF' > a.txt\nnotes\nEOF\nkill $(pgrep vite)", "kill $(pgrep vite)"],
  ])("finds it in %s", (line, kill) => {
    expect(killBySearch(line)).toBe(kill);
  });

  it.each([
    // A number the task kept, checked first.
    `P=$(cat server.pid); C=$(ps -p $P -o command=); case "$C" in *"http.server 8767"*) kill $P; sleep 1; ps -p $P -o pid= || echo gone;; esac`,
    `ps -o command= -p 77177 | grep -q 'relay while' && kill 77177`,
    `pid=$(lsof -tiTCP:47631 -sTCP:LISTEN); cmd=$(ps -o command= -p "$pid"); case "$cmd" in *"http.server 47631"*) kill "$pid";; esac`,
    // The children of a number the task kept.
    "kill 2418; kill $(pgrep -P 2418) 6929 288 2>/dev/null; sleep 1; pgrep -fl 'bash read.sh'",
    "loop=$(pgrep -P $main); kids=$(pgrep -P $loop); kill $main $loop $kids",
    // Another computer's or a virtual machine's.
    `ssh -o BatchMode=yes server 'kill $(pgrep -f "cat .*fifo")'`,
    `ssh server "ps aux | grep vite | awk '{print \\$2}' | xargs kill"`,
    "ssh server <<'EOF'\nkill $(pgrep vite)\nEOF",
    "docker exec lab sh -c 'pgrep vite | xargs kill'",
    "pgrep -f vite | xargs -I{} ssh server kill {}",
    // It ends nothing, or the search feeds something else.
    "kill -0 $(pgrep -f vite) && echo up",
    "pgrep -fl vite; kill 4242",
    "for p in $(pgrep vite); do ps -p $p; done; for p in 41 42; do kill $p; done",
    `grep -rn 'kill $(pgrep' docs # kill $(pgrep vite)`,
    // A line it cannot read runs.
    "kill $(pgrep vite",
  ])("finds none in %s", (line) => {
    expect(killBySearch(line)).toBeUndefined();
  });
});

describe("a crewmate's call with a kill fed by a search", () => {
  const LINE = "kill $(pgrep -f 'cat .*tmp/export.fifo')";
  const ran = async (action: GateAction): Promise<GateVerdict> => ({
    run: true,
    step: "full",
    key: actionKey(action),
  });

  /** Asks each runtime's own entry point, under Full access, and answers what each told its model. */
  async function refusals(cwd: string, shell: TaskShell): Promise<Record<string, string>> {
    const { hook } = claudeActionGate({
      cwd,
      shell,
      approval: () => ({ mode: "full" }),
      ask: ran,
      clientMode: () => "bypassPermissions",
    });
    const claude = await hook(
      {
        hook_event_name: "PreToolUse",
        tool_name: "Bash",
        tool_input: { command: LINE },
        tool_use_id: "u1",
      } as never,
      "u1",
      { signal: new AbortController().signal },
    );
    const agent: { beforeToolCall?: (context: unknown) => Promise<{ reason?: string }> } = {};
    const spec = { cwd, shell, tools: [], actionGate: ran };
    gatePiCalls({ agent: agent as never, sessionId: "s" }, spec);
    const pi = await agent.beforeToolCall?.({
      toolCall: { id: "b1", name: "bash" },
      args: { command: LINE },
    });
    const antigravity = await new CrewGate(() => spec).answer(
      { name: "run_command", kind: "execute", rawInput: { CommandLine: LINE } },
      [
        { kind: "allow_once", optionId: "ran" },
        { kind: "reject_once", optionId: "refused" },
      ],
    );
    const output = (claude as { hookSpecificOutput?: { permissionDecisionReason?: string } })
      .hookSpecificOutput;
    return {
      claude: output?.permissionDecisionReason ?? "ran",
      pi: pi?.reason ?? "ran",
      antigravity: JSON.stringify(antigravity).includes("refused") ? "refused" : "ran",
    };
  }

  it("is refused by every runtime under Full access, says what to run instead, and is counted", async () => {
    const data = scratchDir("infinitary-kill-by-search-");
    const env = { [AXI_KEY_ENV]: join(data, "task-channel", "a1.key") };
    const told = await refusals(data, { env, path: [] });
    for (const runtime of ["claude", "pi"]) {
      expect(told[runtime]).toContain("the programs other tasks and the person run");
      expect(told[runtime]).toContain("kill <pid> with the number you kept");
    }
    expect(told.antigravity).toBe("refused");
    const lines = readFileSync(join(data, "logs", "refused-commands.log"), "utf8").trimEnd();
    expect(
      lines.split("\n").map((line) => line.replace(/^\d{4}-\d\d-\d\dT[\d:]{8}Z /, "")),
    ).toEqual(Array(3).fill(`kill by search [${LINE}] in ${data}`));
  });

  it("runs in a session whose commands run in an environment of its own", async () => {
    const data = scratchDir("infinitary-kill-by-search-");
    const env = { [AXI_KEY_ENV]: join(data, "task-channel", "a1.key") };
    expect(await refusals(data, { env, path: [], enter: "/lab/enter" })).toEqual({
      claude: "ran",
      pi: "ran",
      antigravity: "ran",
    });
    expect(existsSync(join(data, "logs"))).toBe(false);
  });
});
