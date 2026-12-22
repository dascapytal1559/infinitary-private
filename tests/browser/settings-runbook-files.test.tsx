import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import janeStreetVp from "../fixtures/persona-runbook/personas/skills/persona/personas/jane-street-vp.md?raw";
import kun from "../fixtures/persona-runbook/personas/skills/persona/personas/kun.md?raw";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { openSize, openWindow } from "./window";

// INF-570's approved plan, the captain's answer on where personas show: "Files list in its
// Runbooks entry. Every runbook gains it; personas are one click below Runbooks, not a tab."
// Its part's done line: the Persona registry's entry lists its personas and opens each to read,
// on the first mate's computer and on one that controls it, and no runbook action is lost.
const PERSONAS = [
  "guide.md",
  "runbook.json",
  "skills/persona/SKILL.md",
  "skills/persona/personas/TEMPLATE.md",
  "skills/persona/personas/jane-street-vp.md",
  "skills/persona/personas/kun.md",
];

test("a runbook of the captain's own lists its files in its open entry and opens each to read, here and from another computer", async () => {
  await openSize();
  const bridge = fakeBridge(await seededHome());
  await openWindow(bridge);
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Runbooks", exact: true }));
  const entry = async () => {
    await userEvent.click(page.getByRole("button", { name: /^Persona registry/ }));
    return page.getByRole("region", { name: /^Files/ });
  };

  const here = await entry();
  await expect.element(here).toHaveAccessibleName("Files · Read only");
  await listsEvery(here);
  // View, which opens a read-only copy on this computer, stays beside the list.
  await expect.element(page.getByRole("button", { name: "View Persona registry" })).toBeVisible();
  await readsAs(here, "skills/persona/personas/kun.md", kun);

  const home = useShellStore.getState().thisMac;
  useShellStore.setState({
    thisMac: {
      role: "view",
      // i18n-exempt: a test's stand-in computer name, never drawn for a person
      name: "Studio",
      address: "studio.local",
      joinedAt: 1_000,
      contact: "in-reach",
      readOnly: null,
      heardAt: 2_000,
      caughtUp: 0,
      homeSettings: true,
    },
  });
  const there = await entry();
  await expect.element(there).toHaveAccessibleName("Files on Studio · Read only");
  await listsEvery(there);
  await expect
    .element(page.getByRole("button", { name: "View Persona registry" }))
    .not.toBeInTheDocument();
  await readsAs(there, "skills/persona/personas/jane-street-vp.md", janeStreetVp);
  useShellStore.setState({ thisMac: home });

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});

/** The list holds a button for each of the runbook's files and nothing else. */
async function listsEvery(list: ReturnType<typeof page.getByRole>): Promise<void> {
  for (const name of PERSONAS)
    await expect.element(list.getByRole("button", { name, exact: true })).toBeVisible();
  expect(list.getByRole("button").elements()).toHaveLength(PERSONAS.length);
}

/** Opens one file of the list in the read-only reader, which shows the whole file, then closes it. */
async function readsAs(
  list: ReturnType<typeof page.getByRole>,
  name: string,
  text: string,
): Promise<void> {
  await userEvent.click(list.getByRole("button", { name, exact: true }));
  const reader = page.getByRole("dialog");
  await expect.element(reader).toBeVisible();
  await expect.poll(() => reader.element().querySelector("pre")?.textContent).toBe(text);
  await userEvent.keyboard("{Escape}");
  await expect.element(reader).not.toBeInTheDocument();
}
