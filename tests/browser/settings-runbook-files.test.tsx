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
// INF-971's approved plan, from the captain's "can we make clicking on a runbook expands
// filestrcuture in the list view, instead of showing list of files in the detailed view?": the
// files unfold as a tree under the runbook's row, files before folders, a folder holding only one
// folder sharing its row, and a picked file shows read only in place of the runbook's page. In a
// window on another computer, Open folder lists the personal folder with the same tree.
// The guide in the same entry: "i expect runbook to render markdown for Guide".
// The app's 128 px icon, which the seed puts in the runbook as its picture.
const PICTURE = "icon.png";
/** The rows of the Persona registry's tree, in the order they stand. */
const ROWS = [
  "guide.md",
  PICTURE,
  "runbook.json",
  "skills/persona",
  "SKILL.md",
  "personas",
  "jane-street-vp.md",
  "kun.md",
  "TEMPLATE.md",
];

test("a runbook of the captain's own draws its guide, unfolds its files under its row and shows each in place, here and from another computer", async () => {
  await openSize();
  const bridge = fakeBridge(await seededHome());
  await openWindow(bridge);
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Runbooks", exact: true }));
  const unfold = async (label: string) => {
    await userEvent.click(page.getByRole("button", { name: /^Persona registry/ }).first());
    const tree = page.getByRole("list", { name: label, exact: true });
    await expect.element(tree).toBeVisible();
    return tree;
  };

  const here = await unfold("Files · Read only");
  await listsEvery(here);
  await drawsGuide();
  // The Files list has left the runbook's page, and View stays on it.
  expect(document.querySelector("[data-list-entry] [data-list-child]")).toBeNull();
  await expect.element(page.getByRole("button", { name: "View Persona registry" })).toBeVisible();
  await readsAs(
    "skills/persona/personas/kun.md",
    kun,
    "Persona registry / skills / persona / personas",
  );
  await showsPicture(PICTURE, 128);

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
  await listsEvery(await unfold("Files on Studio · Read only"));
  await expect
    .element(page.getByRole("button", { name: "View Persona registry" }))
    .not.toBeInTheDocument();
  await readsAs(
    "skills/persona/personas/jane-street-vp.md",
    janeStreetVp,
    "Persona registry / skills / persona / personas",
  );

  // Esc from the runbook's row closes it, and its overview holds Open folder.
  await userEvent.keyboard("{Escape}");
  await userEvent.click(page.getByRole("button", { name: "Open folder", exact: true }));
  const folder = page.getByRole("region", { name: "Files on Studio · Read only" });
  const file = folder.getByRole("button", { name: "guide.md", exact: true });
  await userEvent.click(file);
  await expect
    .element(folder.getByRole("region", { name: "personas/guide.md", exact: true }))
    .toHaveTextContent("Persona registry");
  await userEvent.keyboard("{Escape}");
  expect(folder.getByRole("region").elements()).toHaveLength(0);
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

/** The tree holds a row for each of the runbook's files and folders and nothing else. */
async function listsEvery(tree: ReturnType<typeof page.getByRole>): Promise<void> {
  await expect
    .poll(() =>
      [...tree.element().querySelectorAll("[data-list-child]")].map((row) => row.textContent),
    )
    .toEqual(ROWS);
}

const childRow = (path: string) =>
  document.querySelector(`[data-list-child="${CSS.escape(path)}"]`) as HTMLButtonElement;

/**
 * Opens one file of the tree in place of the runbook's page, with its whole text, its name over
 * where it stands, and its row lit; Close brings the page back and lands on the row.
 */
async function readsAs(path: string, text: string, folders: string): Promise<void> {
  await userEvent.click(childRow(path));
  const shown = page.getByRole("region", { name: path, exact: true });
  await expect.poll(() => shown.element().querySelector("pre")?.textContent).toBe(text);
  await expect.element(shown.getByRole("heading")).toHaveTextContent(path.split("/").at(-1) ?? "");
  await expect.poll(() => shown.element().textContent).toContain(folders);
  await expect.poll(() => shown.element().textContent).toContain("Read only");
  await expect.element(childRow(path)).toHaveAttribute("aria-current", "true");
  expect(page.getByRole("dialog").elements()).toHaveLength(0);
  expect(document.querySelector("[data-runbook-guide]")).toBeNull();
  await userEvent.click(shown.getByRole("button", { name: "Close", exact: true }));
  await expect.element(shown).not.toBeInTheDocument();
  await expect.element(childRow(path)).toHaveFocus();
}

/** Opens a picture of the tree in place as an image, drawn at its own width in pixels. */
async function showsPicture(name: string, width: number): Promise<void> {
  await userEvent.click(childRow(name));
  const picture = page
    .getByRole("region", { name, exact: true })
    .getByRole("img", { name, exact: true });
  await expect.poll(() => (picture.element() as HTMLImageElement).naturalWidth).toBe(width);
  await userEvent.keyboard("{Escape}");
  await expect.element(picture).not.toBeInTheDocument();
}
