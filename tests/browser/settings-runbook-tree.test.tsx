import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * INF-971's approved plan for the captain's "can we make clicking on a runbook expands
 * filestrcuture in the list view", with their two answers on it: one runbook stays unfolded at a
 * time, and its folders start open. A press unfolds and never folds, the arrow folds, the row
 * pressed stays under the pointer, the list stays one Tab stop that the arrows walk without
 * unfolding, → and ← unfold and fold (swapped right to left), Esc empties Find, then closes the
 * file, then the runbook, then leaves Settings, and with room for one side the same tree sits on
 * the runbook's page.
 *
 * Layer: the real window, since focus, scrolling and room are the browser's own. Data: the
 * Persona registry runbook's shape and the built-in Common workflows.
 */

const one = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector);
const row = (id: string) =>
  one<HTMLButtonElement>(`[data-list-group] [data-list-row="${id}"]`) as HTMLButtonElement;
const child = (path: string) =>
  one<HTMLButtonElement>(`[data-list-child="${CSS.escape(path)}"]`) as HTMLButtonElement;
const fold = (id: string) =>
  row(id).parentElement?.querySelector("[data-list-fold]") as HTMLElement;
const children = () => document.querySelectorAll("[data-list-child]").length;
const unfolded = () =>
  [...document.querySelectorAll('[data-list-row][aria-expanded="true"]')].map((node) =>
    node.getAttribute("data-list-row"),
  );
const focused = () =>
  document.activeElement?.getAttribute("data-list-child") ??
  document.activeElement?.getAttribute("data-list-row") ??
  null;
const heading = () => one("[data-list-entry] h2")?.textContent;
const top = (element: Element) => element.getBoundingClientRect().top;
const keys = (names: string) => userEvent.keyboard(names);

const KUN = "skills/persona/personas/kun.md";
const PERSONA_ROWS = 9;

test("a runbook's files unfold under its row by pointer and by keys, and sit on its page where there is one side", async () => {
  await openSize();
  const answers = await seededHome();
  const read = answers["inf:runbooks:files"];
  if (typeof read !== "function") throw new Error("The seeded home answers each folder's list");
  const bridge = fakeBridge({
    ...answers,
    // One folder that cannot be read.
    "inf:runbooks:files": (request) =>
      request.kind === "builtin" && request.id === "testing"
        ? Promise.reject(new Error("unreadable"))
        : read(request),
  });
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Runbooks", exact: true }));
  await expect.poll(() => row("sequences")).not.toBeNull();

  // Nothing is unfolded until a runbook is pressed, and pressing it again never folds it.
  expect(unfolded()).toEqual([]);
  await userEvent.click(row("personas"));
  await expect.poll(children).toBe(PERSONA_ROWS);
  await userEvent.click(row("personas"));
  expect(unfolded()).toEqual(["personas"]);

  // Its row, pressed while a file shows, brings the runbook's page back.
  await userEvent.click(child(KUN));
  await expect.poll(heading).toBe("kun.md");
  await userEvent.click(row("personas"));
  await expect.poll(heading).toBe("Persona registry");
  expect(unfolded()).toEqual(["personas"]);

  // The next one folds the last, and stays where it was pressed though rows above it went.
  const before = top(row("sequences"));
  await userEvent.click(row("sequences"));
  await expect.poll(unfolded).toEqual(["sequences"]);
  await expect.poll(() => child("guide.md")).not.toBeNull();
  expect(child(KUN)).toBeNull();
  expect(Math.abs(top(row("sequences")) - before)).toBeLessThan(1);

  // The arrow folds and unfolds and leaves the page alone.
  await userEvent.click(fold("sequences"));
  expect(unfolded()).toEqual([]);
  expect(heading()).toBe("Common workflows");
  await userEvent.click(fold("personas"));
  await expect.poll(children).toBe(PERSONA_ROWS);
  expect(heading()).toBe("Common workflows");

  // A folder opens and closes; folding the runbook leaves a shown file, and lights its row.
  await userEvent.click(child("skills/persona/"));
  expect(children()).toBe(4);
  await userEvent.click(child("skills/persona/"));
  expect(children()).toBe(PERSONA_ROWS);
  await userEvent.click(child(KUN));
  await expect.poll(heading).toBe("kun.md");
  await userEvent.click(fold("personas"));
  expect(heading()).toBe("kun.md");
  expect(row("personas").getAttribute("aria-current")).toBe("true");

  // A list that cannot be read says so under its row.
  await userEvent.click(row("testing"));
  await expect
    .poll(() => row("testing").parentElement?.querySelector("[data-list-note]")?.textContent)
    .toBe("Could not open this folder. Please try again.");

  // The keys: the list is one Tab stop, and ← folds, → unfolds, then steps in.
  await userEvent.click(row("personas"));
  await expect.poll(children).toBe(PERSONA_ROWS);
  expect(document.querySelectorAll('[data-list-scroll] [tabindex="0"]')).toHaveLength(1);
  await keys("{ArrowLeft}");
  expect(unfolded()).toEqual([]);
  expect(heading()).toBe("Persona registry");
  await keys("{ArrowRight}");
  await expect.poll(children).toBe(PERSONA_ROWS);
  await keys("{ArrowRight}");
  expect(focused()).toBe("guide.md");
  await expect.poll(heading).toBe("guide.md");
  await keys("{ArrowLeft}");
  expect(focused()).toBe("personas");
  await expect.poll(heading).toBe("Persona registry");

  // ↓ walks every row, a folder leaving what is shown; ← and → close and open it.
  await keys("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
  expect(focused()).toBe("skills/persona/");
  expect(heading()).toBe("runbook.json");
  expect(document.querySelectorAll('[data-list-scroll] [tabindex="0"]')).toHaveLength(1);
  await keys("{ArrowLeft}");
  expect(children()).toBe(4);
  await keys("{ArrowRight}");
  expect(children()).toBe(PERSONA_ROWS);
  await keys("{ArrowRight}");
  expect(focused()).toBe("skills/persona/SKILL.md");
  await expect.poll(heading).toBe("SKILL.md");
  await keys("{ArrowLeft}");
  expect(focused()).toBe("skills/persona/");
  await keys("{ArrowUp}");
  expect(focused()).toBe("runbook.json");

  // Walking past a runbook opens it and unfolds nothing; Home and End reach the list's ends.
  await keys("{Home}");
  expect(focused()).toBe("personas");
  await userEvent.click(fold("personas"));
  await keys("{ArrowDown}");
  expect(focused()).toBe("sequences");
  await expect.poll(heading).toBe("Common workflows");
  expect(unfolded()).toEqual([]);
  await keys("{ArrowUp}");
  expect(focused()).toBe("personas");
  expect(unfolded()).toEqual([]);

  // Right to left, ← unfolds and → folds.
  document.documentElement.dir = "rtl";
  await keys("{ArrowLeft}");
  await expect.poll(children).toBe(PERSONA_ROWS);
  await keys("{ArrowRight}");
  expect(unfolded()).toEqual([]);
  await keys("{ArrowLeft}");
  await expect.poll(children).toBe(PERSONA_ROWS);
  document.documentElement.dir = "ltr";

  // Esc empties Find, then closes the file, then the runbook, then leaves Settings.
  await userEvent.click(child(KUN));
  await expect.poll(heading).toBe("kun.md");
  const find = page.getByRole("searchbox", { name: /^Find in \d+ runbooks$/ });
  await userEvent.type(find, "persona");
  await keys("{Escape}");
  await expect.element(find).toHaveValue("");
  expect(heading()).toBe("kun.md");
  await keys("{Escape}");
  await expect.poll(heading).toBe("Persona registry");
  expect(focused()).toBe(KUN);
  await keys("{Escape}");
  await expect.poll(heading).toMatch(/^\d+ runbooks$/);
  expect(focused()).toBe("personas");
  await keys("{Escape}");
  await expect.poll(() => one("[data-list-page='runbooks']")).toBeNull();

  // One side: no arrows in the list, and the tree stands on the runbook's page.
  await page.viewport(820, 700);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Runbooks", exact: true }));
  await expect.poll(() => one("[data-list-page][data-narrow]")).not.toBeNull();
  await expect.poll(() => row("personas")).not.toBeNull();
  expect(document.querySelectorAll("[data-list-fold]")).toHaveLength(0);
  await userEvent.click(row("personas"));
  const tree = page.getByRole("region", { name: "Files\u2003Read only" });
  await expect.element(tree).toBeVisible();
  await expect.poll(children).toBe(PERSONA_ROWS);
  child("guide.md").focus();
  await keys("{ArrowDown}{ArrowDown}");
  expect(focused()).toBe("runbook.json");
  expect(heading()).toBe("Persona registry");
  await keys("{Enter}");
  await expect.poll(heading).toBe("runbook.json");
  expect(children()).toBe(0);
  await userEvent.click(page.getByRole("button", { name: "Close", exact: true }));
  await expect.poll(heading).toBe("Persona registry");
  await expect.poll(focused).toBe("runbook.json");

  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
