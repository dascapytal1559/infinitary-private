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
// INF-589's row 23, the captain's answer: "I actually think Run Books should use its own viewer,
// much like the other registry pages"; its part shows a picked file in place in the runbook's
// entry on every window, pictures as images and text as text.
// The guide in the same entry: "i expect runbook to render markdown for Guide".
// The app's 128 px icon, which the seed puts in the runbook as its picture.
const PICTURE = "icon.png";
const PERSONAS = [
  "guide.md",
  PICTURE,
  "runbook.json",
  "skills/persona/SKILL.md",
  "skills/persona/personas/TEMPLATE.md",
  "skills/persona/personas/jane-street-vp.md",
  "skills/persona/personas/kun.md",
];

test("a runbook of the captain's own draws its guide, lists its files in its open entry and shows each in place, here and from another computer", async () => {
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
  await drawsGuide();
  // View, which opens a read-only copy on this computer, stays beside the list.
  await expect.element(page.getByRole("button", { name: "View Persona registry" })).toBeVisible();
  await readsAs(here, "skills/persona/personas/kun.md", kun);
  await showsPicture(here, PICTURE, 128);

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

/** The guide reads as headings, a marked list, bold and code, with none of the marks its file writes them by. */
async function drawsGuide(): Promise<void> {
  const guide = page.getByRole("heading", { name: "Guide", exact: true });
  await expect.element(guide).toBeVisible();
  const drawn = document.querySelector("[data-runbook-guide]") as HTMLElement;
  const of = (tag: string) => [...drawn.querySelectorAll(tag)].map((node) => node.textContent);
  expect(of("h4")).toEqual(["Persona registry"]);
  expect(of("h5")).toEqual(["When the captain names a persona"]);
  expect(of("strong")).toEqual(["Kun", "Jane Street VP"]);
  expect(of("code")).toEqual(["persona", "Open the persona skill and answer as <name>."]);
  expect(of("li")).toHaveLength(2);
  // Settings' list pages take the marks off their own rows' lists.
  expect(getComputedStyle(drawn.querySelector("li") as HTMLElement).listStyleType).toBe("disc");
  expect(drawn.textContent).not.toMatch(/[#*`]/);
}

/** The list holds a button for each of the runbook's files and nothing else. */
async function listsEvery(list: ReturnType<typeof page.getByRole>): Promise<void> {
  for (const name of PERSONAS)
    await expect.element(list.getByRole("button", { name, exact: true })).toBeVisible();
  expect(list.getByRole("button").elements()).toHaveLength(PERSONAS.length);
}

/**
 * Opens one file of the list in place, under the list in the same entry, with its whole text and
 * the reading focus; Esc puts it away and gives focus back to its button, leaving the entry open.
 */
async function readsAs(
  list: ReturnType<typeof page.getByRole>,
  name: string,
  text: string,
): Promise<void> {
  const button = list.getByRole("button", { name, exact: true });
  await userEvent.click(button);
  const shown = list.getByRole("region", { name, exact: true });
  await expect.poll(() => shown.element().querySelector("pre")?.textContent).toBe(text);
  await expect.element(button).toHaveAttribute("aria-pressed", "true");
  expect(page.getByRole("dialog").elements()).toHaveLength(0);
  await expect.poll(() => shown.element().contains(document.activeElement)).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.element(shown).not.toBeInTheDocument();
  await expect.element(button).toHaveFocus();
  await expect.element(list).toBeVisible();
}

/** Opens a picture of the list in place as an image, drawn at its own width in pixels. */
async function showsPicture(
  list: ReturnType<typeof page.getByRole>,
  name: string,
  width: number,
): Promise<void> {
  await userEvent.click(list.getByRole("button", { name, exact: true }));
  const picture = list.getByRole("region", { name, exact: true }).getByRole("img", { name });
  await expect.poll(() => (picture.element() as HTMLImageElement).naturalWidth).toBe(width);
  await userEvent.keyboard("{Escape}");
  await expect.element(picture).not.toBeInTheDocument();
}
