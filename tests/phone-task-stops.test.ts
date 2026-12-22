import { describe, expect, it } from "vitest";
import { simulatorStops, stopsCommand } from "../scripts/phone-task-stops";
import { tieMachine } from "../src/core/placed/machineTies";
import simulator from "./fixtures/memory-warnings/booted-simulator.json";

// A memory warning counted a crewmate's phone check simulators outside every task, since the gate registered no
// stop for them; the gate now registers one naming each simulator, which the memory reading's tie reads. The
// booted iPad simulator's launchd_sim files are the memory warnings' own reading; the answer is the stops
// command's, as a crewmate's shell printed it.
const udid = "72C3D9BB-44D8-4C57-9B7F-82E4E3994DFF";
const added = `added: s3
stops[1]{id,label,command}:
  s3,"Delete the phone check's ipad simulator ${udid}","…"
`;
const task = { taskId: "8727a6dc", key: "INF-653", prefixes: [] };

describe("a phone check's simulators count as its task's", () => {
  it("registers a stop the memory reading ties the booted simulator to the task by", async () => {
    const calls: string[][] = [];
    await simulatorStops(async (args) => {
      calls.push(args);
      return added;
    }).register(udid, "ipad");
    const stops = calls.flatMap((args) => args.slice(-1));
    expect(tieMachine(simulator.launcherFiles, [{ ...task, stops }])).toEqual({
      status: "task",
      taskId: "8727a6dc",
    });
  });

  it("drops the stop by the id its registration answered once the gate deleted the simulator", async () => {
    const calls: string[][] = [];
    const stops = simulatorStops(async (args) => {
      calls.push(args);
      return added;
    });
    await stops.register(udid, "ipad");
    await stops.drop(udid);
    expect(calls.at(-1)).toEqual(["drop", "s3"]);
  });

  it("registers nothing and says nothing in a shell without the stops command, as in CI", async () => {
    const lines: string[] = [];
    const stops = simulatorStops(stopsCommand({ PATH: "/nonexistent" }, 10_000), (line) =>
      lines.push(line),
    );
    await stops.register(udid, "ipad");
    await stops.drop(udid);
    expect(lines).toEqual([]);
  });
});
