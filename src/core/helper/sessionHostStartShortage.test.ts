import type { PlacedEvent } from "@shared/work";
import { expect, it } from "vitest";
import { scriptedClaudeWorld } from "../../../tests/helpers/scriptedClaudeContract";
import { placed, sessionHostHooks, TASK } from "../../../tests/helpers/sessionHostWorld";
import { CLAUDE_CONTROL_PROFILE } from "../claude/claudeQueryCore";
import { PlacedSession, type PlacedSessionLink } from "../placed/placedSession";
import { ClientStartShortage, type SessionEvent } from "../session/session";

sessionHostHooks();

const REFUSED = "Failed to spawn Claude Code process: spawn /opt/claude EAGAIN";

// "Cover every setup or name the reason for excluding it" (AGENTS.md): a client
// the computer had no room to start is retried until there is room, on a
// computer that runs work as on the home's own (`start-shortage.md`).
it("tells the home that a computer that runs work had no room to start the client", async () => {
  const world = await scriptedClaudeWorld();
  const { factory } = world;
  const claude: typeof world = {
    ...world,
    factory: {
      ...factory,
      open: async (spec) => {
        const session = await factory.open(spec);
        const refuse = () => Promise.reject(new ClientStartShortage("EAGAIN", REFUSED));
        return Object.assign(session, { prompt: refuse, promptOrJoin: refuse });
      },
    },
  };
  const at = await placed({ claude });
  await at.order("inf:session:open", [
    {
      orderId: "open:1",
      task: TASK,
      spec: { ...at.spec, binding: { backend: "claude" }, model: claude.model },
    },
  ]);
  const link = {
    task: TASK,
    backend: "claude",
    recordDir: "/tmp/t-1",
    order: at.order,
    inReach: () => true,
    takesIdleLetGo: () => true,
    copy: async () => {},
  } as unknown as PlacedSessionLink;
  const conversation = () =>
    new PlacedSession(link, CLAUDE_CONTROL_PROFILE, {
      sessionId: "0f3a2c1e-5b6d-4e7f-8a9b-0c1d2e3f4a5b",
      backend: "claude",
      controlProfile: CLAUDE_CONTROL_PROFILE,
      streaming: false,
    });
  const asking = conversation();
  const refused = asking.prompt("Go.", undefined, "rows:5").catch((error: unknown) => error);
  await at.ended(1);
  const there: PlacedEvent[] = at.home.events.map((record) => record.event);
  for (const event of there) await asking.take(event);
  const caught = await refused;
  expect(caught).toBeInstanceOf(ClientStartShortage);
  expect(caught).toMatchObject({ code: "EAGAIN", message: REFUSED });

  // A home that restarted meanwhile follows the turn without the prompt it asked.
  const restarted = conversation();
  const heard: SessionEvent[] = [];
  restarted.subscribe((event) => heard.push(event));
  for (const event of there) await restarted.take(event);
  expect(heard.filter((event) => event.type === "continuation_ended")).toEqual([
    { type: "continuation_ended", error: REFUSED, startShortage: true },
  ]);
});
