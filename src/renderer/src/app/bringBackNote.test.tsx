/**
 * What the revert icon and the command say when a note stays closed:
 * "A note that stays closed says why ... for the icon and the command under
 * the message box" (docs/composer.md, "Bringing back a note").
 */
import * as m from "@shared/i18n/messages.generated";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useShellStore } from "./store";
import { resetShell } from "./storeTestKit";

// The store loads first: reached through the return's own module it would build itself from
// slices that have not loaded yet, and stay broken for each test file its worker runs next.

import { phoneCommand } from "../phone/phoneCommands";
import { usePhoneStore } from "../phone/phoneStore";
import { revertGotIt } from "./bringBackNote";
import { ComposerNoticeView } from "./ComposerNotice";

afterEach(() => {
  vi.unstubAllGlobals();
  usePhoneStore.setState(usePhoneStore.getInitialState());
  resetShell();
});

async function lineAfter(bringBack: () => Promise<unknown>): Promise<string> {
  vi.stubGlobal("window", { infinitary: { cards: { bringBack } } });
  await revertGotIt("card-meter");
  const notice = useShellStore.getState().composerNotice;
  return notice
    ? renderToStaticMarkup(<ComposerNoticeView width="100%" notice={notice} onDismiss={() => {}} />)
    : "";
}

describe("a Got it whose note stays closed", () => {
  it("shows the first mate's own reason under the message box", async () => {
    const line = await lineAfter(async () => ({ refusal: m.cardBringBackOtherRefusal() }));
    expect(line).toContain(
      "Only a note you closed with Got it comes back. This card closed another way.",
    );
  });

  it("says it could not be brought back when the request failed with no reason", async () => {
    const line = await lineAfter(async () => {
      throw new Error("the connection closed");
    });
    // The apostrophe is escaped in markup.
    expect(line).toContain("be brought back. Try again.");
  });
});

/** "a keyboard beside a tablet or phone reaches" these screens whole (docs/keyboard.md, "On a phone's screen"). */
describe("Revert your last Got it in a browser at phone width", () => {
  it("runs, and shows Home from another tab", () => {
    usePhoneStore.setState({ drawn: true, tab: "tasks" });
    expect(phoneCommand("cards.bring-back-note")).toBe("window");
    expect(usePhoneStore.getState().tab).toBe("home");
  });
});
