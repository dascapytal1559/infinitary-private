import { createServer } from "node:net";
import { setImmediate as turn } from "node:timers/promises";
import { describe, expect, it, onTestFinished } from "vitest";
import { home } from "../../../tests/helpers/connectionHome";
import { hostEnv } from "../hostEnv";
import { startProgram } from "../programThread";

/** The programs the first case closes and listens beside: a fixed count of listens can end before many start. */
const PROGRAMS = 100;

/**
 * Missing folders a program is looked for in before it is found. On Linux the
 * new program does that looking itself, still holding its copy of every
 * listener, so this makes the moment a port stays held long enough to meet.
 * On a Mac libuv looks before the program is born, so there it only costs time.
 */
const MISSING_FOLDERS = process.platform === "linux" ? 6_000 : 0;

/** Keeps the programs' thread starting one program after another until the test ends. */
function keepProgramsStarting(): { ended: number } {
  const programs = { ended: 0 };
  const env = hostEnv();
  const slowToStart = { ...env, PATH: `${"/missing:".repeat(MISSING_FOLDERS)}${env.PATH}` };
  let going = true;
  const loops = [1, 2, 3, 4].map(async () => {
    while (going) {
      await startProgram({
        file: "git",
        args: ["--version"],
        env: slowToStart,
        maxBuffer: 1024,
      }).ended;
      programs.ended += 1;
    }
  });
  onTestFinished(async () => {
    going = false;
    await Promise.all(loops);
  });
  return programs;
}

/**
 * A program the programs' thread is starting holds a copy of the listener the
 * home just closed, so a listen that does not wait for it is refused as in
 * use, and devices find no home until pairing next changes (INF-20327).
 */
describe("a port the home closes and listens on again while programs start", () => {
  it("is where paired devices still find it, every time", async () => {
    const problems: string[] = [];
    const at = await home({ onProblem: (text) => problems.push(text) });
    const programs = keepProgramsStarting();
    let rounds = 0;
    let listened = 0;
    while (programs.ended < PROGRAMS) {
      rounds += 1;
      const { id } = at.pairing.invite({ kind: "view", at: at.at });
      await at.connection.settled();
      if (at.connection.listening().includes(at.at)) listened += 1;
      // Listening and closing alone never end this turn, so no program's end would be heard and the loop would never end.
      await turn();
      at.pairing.stop(id);
      await at.connection.settled();
      expect(at.connection.listening()).toEqual([]);
    }
    expect({ listened, problems }).toEqual({ listened: rounds, problems: [] });
  });

  it("is still refused, and said, while something else holds it", async () => {
    const problems: string[] = [];
    const at = await home({ onProblem: (text) => problems.push(text) });
    const other = createServer();
    await new Promise<void>((resolve) => other.listen(at.port, "127.0.0.1", resolve));
    onTestFinished(() => void other.close());
    keepProgramsStarting();
    const { id } = at.pairing.invite({ kind: "view", at: at.at });
    await at.connection.settled();
    expect(at.connection.listening()).toEqual([]);
    expect(problems).toEqual([expect.stringMatching(/^could not listen: .*EADDRINUSE/)]);
    at.pairing.stop(id);
  });
});
