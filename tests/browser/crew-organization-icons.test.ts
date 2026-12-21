import type { ShellPreferences } from "@shared/preferences";
import type { ProjectView } from "@shared/tasks";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

// The captain: "Can we get project groups an icon as well?", and their answers
// on its plan: the icon alone in the ring's middle, its name under it only
// while it is rested on, letters while the group has no picture, and Names as
// it was (docs/crew-orbits.md, "Project groups").

const sun = (project: string) =>
  document.querySelector<HTMLElement>(`[data-project-sun][aria-label="${project}"]`);
const mark = () => document.querySelector<HTMLElement>("[data-organization]");
const tile = () => mark()?.querySelector<HTMLElement>(".fm-project-icon") ?? null;
const box = (element: Element | null) => {
  if (!element) throw new Error("Nothing is drawn there");
  return element.getBoundingClientRect();
};
const middle = (element: Element | null) => {
  const { x, y, width, height } = box(element);
  return { x: x + width / 2, y: y + height / 2 };
};

test("A group's ring holds its icon, its letters without one, and its name on Names", async () => {
  const home = subscribed(
    await seededHome({
      projects: [
        { name: "billing", key: "BIL", crew: 2, owner: "acme-labs" },
        { name: "support", key: "SUP", crew: 2, owner: "acme-labs" },
        { name: "storefront", key: "SHOP", crew: 1 },
      ],
      organizations: [{ owner: "acme-labs", name: "Acme Labs", icon: true }],
    }),
  );
  const bridge = fakeBridge(home);
  await openSize();
  await openWindow(bridge);
  const board = home["inf:tasks:board"];
  if (!board || typeof board === "function") throw new Error("The seeded home read no board");
  let seq = board.seq;
  const draw = (organization: ProjectView["organization"]) =>
    bridge.push("inf:tasks", {
      ...board,
      seq: ++seq,
      projects: board.projects.map((project) =>
        project.organization ? { ...project, organization } : project,
      ),
    });
  bridge.push("inf:tasks", board);

  await expect.poll(() => tile()?.tagName).toBe("IMG");
  await expect
    .poll(() => {
      const [icon, a, b] = [tile(), sun("billing"), sun("support")].map(middle);
      if (!icon || !a || !b) return null;
      return Math.hypot(icon.x - (a.x + b.x) / 2, icon.y - (a.y + b.y) / 2);
    })
    .toBeLessThan(1);

  const name = page.getByText("Acme Labs", { exact: true });
  const shown = () => Number(getComputedStyle(name.element()).opacity);
  expect(shown()).toBe(0);
  mark()?.focus();
  await expect.poll(shown).toBe(1);
  expect(box(name.element()).top).toBeGreaterThan(box(tile()).bottom);

  const id = "github.com/acme-labs";
  draw({ id, name: "Acme Labs" });
  await expect.poll(() => tile()?.textContent).toBe("AL");
  draw({ id, name: "Billing and support" });
  await expect.poll(() => mark()?.getAttribute("aria-label")).toBe("Billing and support");
  expect(tile()?.textContent).toBe("BA");

  const preferences = home["inf:shell:preferences"] as ShellPreferences;
  bridge.push("inf:shell:preferences", {
    ...preferences,
    appearance: { ...preferences.appearance, projectLabels: "names" },
  });
  await expect.poll(tile).toBeNull();
  expect(mark()?.textContent).toBe("Billing and support");
});
