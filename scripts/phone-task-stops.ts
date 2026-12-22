import { execFile } from "node:child_process";
import { STOPS_COMMAND } from "../src/shared/stopsCommand.ts";

/** A memory warning counted a phone check's simulators outside every task: each booted simulator runs under
 * macOS's own `launchd_sim`, outside the gate's process tree and folders, and its name is not what the app reads.
 * The app ties a simulator to a task when one of the task's registered stops names its identifier
 * (docs/helper.md, "A task's machines"), so in a crewmate's shell the gate registers one for each simulator it
 * makes and drops it once it deleted that simulator itself.
 */
export type StopsRun = (args: string[]) => Promise<string>;

/** The stop's command: it deletes the simulator, and does nothing once the simulator is gone, as when the gate
 * was killed and the next gate's leftover sweep (`scripts/phone-leftovers.ts`) removed it first. */
export function simulatorStopCommand(udid: string): string {
  return `if xcrun simctl list devices | grep -q ${udid}; then xcrun simctl shutdown ${udid}; xcrun simctl delete ${udid}; fi`;
}

/** Runs the stops command with the environment of the shell that started the gate, which carries its task channel. */
export function stopsCommand(env: NodeJS.ProcessEnv, timeout: number): StopsRun {
  return (args) => new Promise((resolve, reject) => {
    execFile(STOPS_COMMAND, args, { env, timeout, encoding: "utf8" }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(error, { output: `${stdout}${stderr}`.trim() }));
      else resolve(stdout);
    });
  });
}

/** The simulators' stops. Outside a crewmate's shell, as in CI or over SSH, the command is missing and nothing is
 * registered; any other failure is logged and the gate goes on, since the stop only decides whose memory it is. */
export function simulatorStops(run: StopsRun, log: (line: string) => void = console.log) {
  const registered = new Map<string, string>();
  let absent = false;
  const failed = (what: string, error: Error & { code?: unknown; output?: string }) => {
    if (error.code === "ENOENT") absent = true;
    else log(`${what}: ${error.output || error.message}`);
  };
  return {
    async register(udid: string, device: string): Promise<void> {
      if (absent) return;
      try {
        const answer = await run(["add", "--label", `Delete the phone check's ${device} simulator ${udid}`,
          simulatorStopCommand(udid)]);
        const id = /^added: (s[1-9][0-9]*)$/m.exec(answer)?.[1];
        if (id) registered.set(udid, id);
        else log(`The stop for simulator ${udid} has no id in its answer: ${answer.trim()}`);
      } catch (error) {
        failed(`The stop for simulator ${udid} was not registered`, error as Error);
      }
    },
    /** After the gate deleted the simulator, so the task's close does not run the stop again. */
    async drop(udid: string): Promise<void> {
      const id = registered.get(udid);
      if (!id) return;
      try {
        await run(["drop", id]);
        registered.delete(udid);
      } catch (error) {
        failed(`The stop ${id} for deleted simulator ${udid} was not dropped`, error as Error);
      }
    },
  };
}
