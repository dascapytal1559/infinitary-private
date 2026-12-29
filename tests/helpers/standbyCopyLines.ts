import type { StandbyView } from "@shared/standby";
import { describe, expect, it } from "vitest";
import type { StandbyStream } from "../../src/core/standby/stream";
import { seedTask } from "../../src/core/tasks/seedTask";
import type { TaskService } from "../../src/core/tasks/taskService";
import { recordDigest } from "./recordDigest";

/** Each line a computer's row read, in the order the windows were told, a line told twice in a row once. */
export function linesTold(told: readonly StandbyView[][], deviceId: string): string[] {
  const lines: string[] = [];
  for (const each of told) {
    const view = each.find((one) => one.deviceId === deviceId);
    const line = !view
      ? "none"
      : view.state === "catching-up"
        ? `catching-up ${view.behind}`
        : view.state;
    if (lines.at(-1) !== line) lines.push(line);
  }
  return lines;
}

/** `standby.test.ts`'s cases, over its homes, computers and stream. */
export function copyLineCases<
  H extends { userData: string; tasks: TaskService },
  C extends { inFlight: number; gate?: Promise<void> },
>({
  home,
  computer,
  stream,
  until,
  copyOf,
  unwatched,
}: {
  home: () => H;
  computer: (id: string) => C;
  stream: (
    at: H,
    computers: C[],
  ) => {
    s: StandbyStream;
    state: (deviceId: string) => StandbyView | undefined;
    lines: (deviceId: string) => string[];
  };
  until: (check: () => boolean, what: string) => Promise<void>;
  copyOf: (there: C) => string;
  unwatched: () => void;
}): void {
  describe("where a copy stands while the home saves", () => {
    // The reported fault: on a busy home whose copy was healthy, the line
    // under Can run your first mate changed between in sync and catching up
    // several times a second (docs/devices.md, "Where each copy stands").
    // Seconds between saves, read from a busy home's record database log.
    const BUSY_HOME_GAPS_MS = [
      260, 270, 310, 260, 1090, 490, 130, 1990, 160, 250, 850, 20, 20, 140, 20,
    ];

    it("a copy that keeps up with a busy home reads in sync from the first save to the last", async () => {
      const at = home();
      const one = computer("one");
      const { s, state, lines } = stream(at, [one]);
      s.start();
      s.name("one", true);
      await until(() => state("one")?.state === "in-sync", "in sync");
      // A quiet moment first, as before a turn's saves: longer than a lag may read in sync.
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      const before = lines("one").length;
      for (const [index, gap] of BUSY_HOME_GAPS_MS.entries()) {
        seedTask(at.tasks, { id: `busy-${index}`, title: `Busy ${index}`, status: "queued" });
        await new Promise((resolve) => setTimeout(resolve, gap));
      }
      await s.settled();
      expect(recordDigest(copyOf(one))).toEqual(recordDigest(at.userData));
      expect(lines("one").slice(before - 1)).toEqual(["in-sync"]);
    });

    it("a copy whose change stays on its way reads catching up, then in sync once it lands", async () => {
      const at = home();
      const one = computer("one");
      unwatched();
      const { s, state } = stream(at, [one]);
      s.start();
      s.name("one", true);
      await until(() => state("one")?.state === "in-sync", "in sync");
      let release = () => {};
      one.gate = new Promise((resolve) => {
        release = resolve;
      });
      seedTask(at.tasks, { id: "slow", title: "Slow", status: "queued" });
      s.flush();
      await until(() => one.inFlight === 1, "the change on its way");
      await until(() => state("one")?.state === "catching-up", "catching up");
      one.gate = undefined;
      release();
      await until(() => state("one")?.state === "in-sync", "in sync again");
      expect(recordDigest(copyOf(one))).toEqual(recordDigest(at.userData));
    });
  });
}
