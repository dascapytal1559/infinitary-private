import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import manifest from "../fixtures/persona-runbook/personas/runbook.json?raw";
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
// The guide in the same entry: "i expect runbook to render markdown for Guide"; then every
// Markdown file: "thoroughly go through our forked settings pages to ensure md are rendered".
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

  const here = await unfold("Files\u2003Read only");
  await listsEvery(here);
  await drawsGuide();
  // The Files list has left the runbook's page, and View stays on it.
  expect(document.querySelector("[data-list-entry] [data-list-child]")).toBeNull();
  await expect.element(page.getByRole("button", { name: "View Persona registry" })).toBeVisible();
  bridge.answer("inf:app:open-external", { ok: true });
  await readsAs(
    "skills/persona/personas/kun.md",
    "Persona registry / skills / persona / personas",
    drawsPersona,
  );
  expect(bridge.requests("inf:app:open-external")).toEqual([[STRATEGY], [POSTS]]);
  // A file that is not Markdown keeps every character, in place of the page as the others are.
  await readsAs("runbook.json", "Persona registry", (shown) => {
    expect(shown.tagName).toBe("PRE");
    expect(shown.textContent).toBe(manifest);
  });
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
  await listsEvery(await unfold("Files on Studio\u2003Read only"));
  await expect
    .element(page.getByRole("button", { name: "View Persona registry" }))
    .not.toBeInTheDocument();
  await readsAs(
    "skills/persona/personas/jane-street-vp.md",
    "Persona registry / skills / persona / personas",
    (shown) => {
      expect(words(shown, "h4")).toEqual(["Jane Street VP"]);
      expect(words(shown, "strong")).toEqual(["Also called:", "Who:", "Use for:", "Last checked:"]);
    },
  );

  // Esc from the runbook's row closes it, and its overview holds Open folder.
  await userEvent.keyboard("{Escape}");
  await userEvent.click(page.getByRole("button", { name: "Open folder", exact: true }));
  const folder = page.getByRole("region", { name: "Files on Studio\u2003Read only" });
  const file = folder.getByRole("button", { name: "guide.md", exact: true });
  await userEvent.click(file);
  const read = folder.getByRole("region", { name: "personas/guide.md", exact: true });
  await expect.poll(() => words(read.element(), "h4")).toEqual(["Persona registry"]);
  await userEvent.keyboard("{Escape}");
  expect(folder.getByRole("region").elements()).toHaveLength(0);
  useShellStore.setState({ thisMac: home });

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});

const words = (drawn: Element, tag: string) =>
  [...drawn.querySelectorAll(tag)].map((node) => node.textContent);

/** The addresses kun.md writes: one as a link's, one bare. */
const STRATEGY = "https://github.com/infinitary-labs/infinitary-apps/blob/main/STRATEGY.md";
const POSTS = "https://x.com/kunchenguid";

/**
 * A persona's file reads as the guide does, its divider drawn and its web links opened by a
 * press; the link to a file beside it, which nothing opens, stays as its file writes it.
 */
async function drawsPersona(shown: Element): Promise<void> {
  expect(words(shown, "h5")).toEqual(["Taste", "Sources"]);
  expect(words(shown, "em")).toEqual(["Source:"]);
  expect(shown.querySelectorAll("hr")).toHaveLength(1);
  expect(words(shown, "a")).toEqual(["the upstream strategy", POSTS]);
  for (const link of shown.querySelectorAll("a")) await userEvent.click(link);
  const [beside, ...others] = (shown.textContent ?? "").match(/\[.*?\]\(.*?\)/g) ?? [];
  expect([beside, others]).toEqual(["[posts](kun-sources/posts.md)", []]);
  expect(shown.textContent).not.toMatch(/[#*`]/);
}

/** The guide reads as headings, a marked list, bold and code, with none of the marks its file writes them by. */
async function drawsGuide(): Promise<void> {
  const guide = page.getByRole("heading", { name: "Guide", exact: true });
  await expect.element(guide).toBeVisible();
  const drawn = document.querySelector("[data-runbook-guide]") as HTMLElement;
  const of = (tag: string) => words(drawn, tag);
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
 * Opens one file of the tree in place of the runbook's page, its words as `reads` checks them,
 * its name over where it stands, and its row lit; Close brings the page back and lands on the row.
 */
async function readsAs(
  path: string,
  folders: string,
  reads: (shown: Element) => void | Promise<void>,
): Promise<void> {
  await userEvent.click(childRow(path));
  const shown = page.getByRole("region", { name: path, exact: true });
  await expect.poll(() => shown.element().querySelector("[data-runbook-reader]")).toBeTruthy();
  await reads(shown.element().querySelector("[data-runbook-reader]") as Element);
  await expect
    .element(shown.getByRole("heading", { level: 2 }))
    .toHaveTextContent(path.split("/").at(-1) ?? "");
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
