import type { IncomingMessage } from "node:http";
import {
  type ProgramRow,
  type ProgramUpdatesView,
  programUpdateRequestSchema,
} from "@shared/programUpdates";
import { controlBody } from "./phoneControlBody";

/** Claude Code's and Antigravity CLI's releases as their sites answered on 2026-12-22, a Mac one release behind each. */
const CLAUDE = { installed: "2.1.351", newest: "2.1.355" };
const AGY = { installed: "1.6.1", newest: "1.6.2" };
const CODEX = "0.179.0";
/** What Build Mac's agy prints when its updater cannot download the release. */
export const PHONE_AGY_FAILS = "error: download returned HTTP 503";
const BUILD_MAC = "device-build-mac";

const offeredRow = (
  program: "claude-code" | "antigravity-cli",
  release: { installed: string; newest: string },
): ProgramRow => ({
  program,
  name: program === "claude-code" ? "Claude Code" : "Antigravity CLI",
  version: release.installed,
  newest: release.newest,
  offered: true,
});

/**
 * The programs the crew runs, as the test home answers `inf:program-updates:*` (INF-623; docs/ios.md, "Updating the
 * programs the crew runs"). It answers every such request, so a phone check never has the core read the release
 * sites or run the updaters of whatever programs the Mac running it has installed. Until `program-updates` says
 * `offered` it answers a home with no program installed. `offered` lists Claude Code and agy one release behind on
 * the test home's computer and on Build Mac, Codex CLI current, and Old Mac too old to be asked. Update marks each
 * offered program on the asked computers as updating; the next status read settles them, Build Mac's agy failing
 * with its updater's words and every other one updated to its newest release.
 */
export function phoneProgramUpdatesStandIn(homeName: string) {
  let view: ProgramUpdatesView = { computers: [] };
  let updating = false;
  const asks: unknown[] = [];
  const settle = () => {
    for (const computer of view.computers)
      computer.programs = computer.programs.map((row) => {
        if (row.step !== "updating") return row;
        if (computer.deviceId === BUILD_MAC && row.program === "antigravity-cli")
          return { ...row, step: "failed", refused: "failed", output: PHONE_AGY_FAILS };
        return { ...row, version: row.newest, offered: false, step: "updated" };
      });
    updating = false;
  };
  return {
    /** The answer to an `inf:program-updates:*` request; undefined for every other channel. */
    answer(channel: string, args: unknown): ProgramUpdatesView | undefined {
      if (channel === "inf:program-updates:status") {
        if (updating) settle();
        return view;
      }
      if (channel !== "inf:program-updates:update") return undefined;
      const request = programUpdateRequestSchema.parse(Array.isArray(args) ? args[0] : undefined);
      asks.push(request);
      const asked = new Set(request.computers.map((computer) => computer.deviceId));
      for (const computer of view.computers)
        if (asked.has(computer.deviceId) && !computer.needsInfinitary)
          computer.programs = computer.programs.map((row) =>
            row.offered ? { ...row, step: "updating" } : row,
          );
      updating = true;
      return view;
    },
    /** `POST program-updates`: `offered` for the list above, an empty body for a home with no program installed. */
    set(said: string) {
      view =
        said === "offered"
          ? {
              computers: [
                {
                  deviceId: null,
                  name: homeName,
                  programs: [
                    offeredRow("claude-code", CLAUDE),
                    offeredRow("antigravity-cli", AGY),
                    {
                      program: "codex-cli",
                      name: "Codex CLI",
                      version: CODEX,
                      newest: CODEX,
                      offered: false,
                    },
                  ],
                },
                {
                  deviceId: BUILD_MAC,
                  name: "Build Mac",
                  programs: [offeredRow("claude-code", CLAUDE), offeredRow("antigravity-cli", AGY)],
                },
                {
                  deviceId: "device-old-mac",
                  name: "Old Mac",
                  needsInfinitary: true,
                  programs: [],
                },
              ],
            }
          : { computers: [] };
      updating = false;
      asks.length = 0;
    },
    /** `GET program-updates-state`: each Update request the phone sent, and the list as it stands. */
    state: () => ({ asks, view }),
    /** The test home's control routes above; undefined for every other route. */
    async command(route: string, request: IncomingMessage): Promise<unknown> {
      if (route === "POST program-updates") {
        this.set(await controlBody(request));
        return { ok: true };
      }
      return route === "GET program-updates-state" ? this.state() : undefined;
    },
  };
}
