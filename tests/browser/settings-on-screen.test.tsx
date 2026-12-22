import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { SecretsView } from "../../src/shared/secrets";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import { openSize, openWindow } from "./window";

/**
 * Intent: the captain's ask, "when I have settings open … and I send a message
 * in first mate can you see the exact rule … I'm looking at", and the approved
 * plan's four outcomes (docs/composer.md, "What is on screen"): an open rule
 * goes with the message by its id, hidden Settings goes with none, an open
 * secret or a list page's overview sends its page alone, and a label taken off with the keyboard sends
 * none and stays off until another place is in front.
 *
 * Layer: the real window on a seeded home holding one rule, reading what each
 * message carried on the window's own channel.
 */

const RULE = {
  id: "plain-words",
  title: "Measure before adding a limit",
  text: "Before adding any limit, measure what it would cap and say the number.",
} as const;

const one = <T extends Element>(selector: string) => document.querySelector<T>(selector);
const label = () => one("[data-voice-input-on-screen]")?.textContent ?? null;
const press = (selector: string) => userEvent.click(page.elementLocator(one(selector) as Element));

test("a message names the Settings page and rule in front of it, and only those", async () => {
  await openSize();
  const home = subscribed(await seededHome(RULE));
  const secrets: SecretsView = {
    ...(home["inf:secrets:view"] as SecretsView),
    availability: "available",
    entries: [
      {
        ref: "website-staging",
        label: "Website deployment",
        version: 1,
        revision: "a".repeat(64),
        updatedAt: Date.UTC(2026, 11, 14, 12),
        environment: "Staging",
        lastRequest: null,
      },
    ],
  };
  const bridge = fakeBridge({
    ...home,
    "inf:secrets:shown": { shown: true },
    "inf:secrets:view": secrets,
    "inf:converse": { ok: true },
  });
  await openWindow(bridge);
  const send = async (words: string) => {
    const before = bridge.requests("inf:converse").length;
    await userEvent.click(messageBoxLocator());
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => bridge.requests("inf:converse").length).toBe(before + 1);
    const [turn] = bridge.requests("inf:converse")[before] ?? [];
    expect(typeof turn === "string" ? turn : turn?.text).toBe(words);
    return typeof turn === "string" ? undefined : turn?.settings;
  };
  const openSettings = () =>
    userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  const openTab = (name: string) =>
    userEvent.click(
      page
        .getByRole("tablist", { name: "Settings sections" })
        .getByRole("tab", { name, exact: true }),
    );

  await openSettings();
  await openTab("Knowledge");
  await expect.poll(() => one(`[data-knowledge-row="${RULE.id}"]`)).not.toBeNull();
  expect(label(), "an empty box names nothing").toBeNull();
  await userEvent.fill(messageBoxLocator(), "What does this page hold?");
  await expect.poll(label).toBe("On screen: Knowledge · Directions");
  await press(`[data-knowledge-row="${RULE.id}"]`);
  await expect.poll(label).toBe("On screen: Knowledge · Measure before adding a limit");
  await userEvent.fill(messageBoxLocator(), "Make this rule cover timeouts");
  expect(await send("Make this rule cover timeouts")).toEqual({
    section: "knowledge",
    item: "d:plain-words",
  });

  // The keyboard reaches the label's button from the field, and focus comes back to it.
  await userEvent.fill(messageBoxLocator(), "Unrelated: what is running?");
  await expect.poll(label).toBe("On screen: Knowledge · Measure before adding a limit");
  const remove = one<HTMLButtonElement>("[data-voice-input-on-screen] button");
  for (let step = 0; step < 4 && document.activeElement !== remove; step += 1)
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  expect(document.activeElement).toBe(remove);
  await userEvent.keyboard("{Enter}");
  await expect.poll(label).toBeNull();
  expect(document.activeElement).toBe(messageBox());
  expect(await send("Unrelated: what is running?")).toBeUndefined();

  // Removing it lasted for that message alone.
  await userEvent.fill(messageBoxLocator(), "And the budget?");
  await expect.poll(label).toBe("On screen: Knowledge · Measure before adding a limit");
  await press("[data-voice-input-on-screen] button");
  await expect.poll(label).toBeNull();
  // Another page in front has a label of its own.
  await openTab("Secrets");
  await expect.poll(label).toBe("On screen: Secrets");
  await expect.poll(() => one('[data-secret-row="website-staging"] summary')).not.toBeNull();
  await press('[data-secret-row="website-staging"] summary');
  await expect
    .poll(() => one<HTMLDetailsElement>('[data-secret-row="website-staging"] > details')?.open)
    .toBe(true);
  expect(label()).toBe("On screen: Secrets");
  expect(await send("And the budget?")).toEqual({ section: "secrets" });

  // A list page's overview names the page alone, and an open entry its own name and id.
  await openTab("Features");
  await userEvent.fill(messageBoxLocator(), "Does upstream have this one?");
  await expect.poll(label).toBe("On screen: Features");
  await press('[data-list-row="project-suns"]');
  await expect.poll(label).toBe("On screen: Features · Project suns");
  expect(await send("Does upstream have this one?")).toEqual({
    section: "fork",
    item: "project-suns",
  });

  await openTab("Secrets");
  await userEvent.fill(messageBoxLocator(), "Is anything waiting on me?");
  await expect.poll(label).toBe("On screen: Secrets");
  await userEvent.click(page.getByRole("button", { name: "Hide", exact: true }));
  await expect.poll(label).toBeNull();
  expect(await send("Is anything waiting on me?")).toBeUndefined();
});
