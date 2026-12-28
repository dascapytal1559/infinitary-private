import {
  HOME_RESTART_OFFER,
  HOME_RESTART_START,
  type HomeRestartAnswer,
  type HomeRestartOffer,
  type HomeUpdate,
  homeRestartRequestSchema,
  homeUpdateSchema,
} from "@shared/homeUpdate";
import { z } from "zod";
import { type ControlRequest, controlBody } from "./phoneControlBody";

/**
 * INF-4012's direction 1 on the test home: the home's own update as `home-update` sets it, standing in for an updater
 * with a newer version out; null answers from the core's own updater. Install moves it to saving the crew's work and
 * Update later back to offered; nothing is ever installed. A check reaches the release source and answers with a newer
 * checkedAt, as the core's updater does; a control body marked `checkFails` stands in for an unreachable source, whose
 * answer keeps the checkedAt the phone already read. A body with `restart` stands in for a home on a build of the fork:
 * the offer covers its main, and the one confirmation that names that offer starts a run at building, which a later
 * `home-update` body moves on.
 */
export function phoneHomeUpdateStandIn() {
  let update: HomeUpdate | null = null;
  let checkFails = false;
  const asks: string[] = [];
  return {
    /** The stand-in's answer to an `inf:home-update:*` request, or undefined when the core's own updater answers. */
    answer(
      channel: string,
      args?: unknown,
    ): HomeUpdate | HomeRestartOffer | HomeRestartAnswer | undefined {
      if (!update || !channel.startsWith("inf:home-update:")) return undefined;
      asks.push(channel);
      const { restart } = update;
      if (channel === HOME_RESTART_OFFER)
        return {
          home: update,
          offer: restart?.main
            ? {
                id: "offer-1",
                target: restart.main,
                running: restart.running,
                built: false,
                stops: update.stops,
                expiresAt: Date.now() + 10 * 60_000,
                waitMinutes: 90,
              }
            : null,
          problem: restart?.main ? null : "Nothing to restart to.",
        };
      if (channel === HOME_RESTART_START) {
        const [asked] = z.tuple([homeRestartRequestSchema]).parse(args);
        const started =
          asked.offer === "offer-1" &&
          asked.target === restart?.main &&
          asked.running === restart.running;
        if (started && restart)
          update = {
            ...update,
            restart: {
              ...restart,
              run: { id: asked.offer, target: asked.target, state: "building", at: Date.now() },
            },
          };
        return { home: update, started, problem: started ? null : "Another confirmation." };
      }
      if (channel === "inf:home-update:later" && restart?.run?.state === "building")
        update = {
          ...update,
          restart: { ...restart, run: { ...restart.run, state: "cancelled", at: Date.now() } },
        };
      if (channel === "inf:home-update:install" && update.step === "offered")
        update = { ...update, step: "saving", waitingFor: update.stops.tasks };
      if (channel === "inf:home-update:later" && update.step === "saving")
        update = { ...update, step: "offered", waitingFor: [] };
      if (channel === "inf:home-update:check" && !checkFails)
        update = { ...update, checkedAt: Date.now() };
      return update;
    },
    /** `POST home-update`: an empty body hands the update back to the core's own updater. */
    set(said: string) {
      const told = said ? JSON.parse(said) : null;
      update = told ? homeUpdateSchema.parse(told) : null;
      checkFails = told?.checkFails === true;
      asks.length = 0;
    },
    /** `GET home-update-state`: what the phone asked, status reads included, and the update as it stands. */
    state: () => ({ asks, update }),
    /** The test home's control routes above; undefined for every other route. */
    async command(route: string, request: ControlRequest): Promise<unknown> {
      if (route === "POST home-update") {
        this.set(await controlBody(request));
        return { ok: true };
      }
      return route === "GET home-update-state" ? this.state() : undefined;
    },
  };
}
