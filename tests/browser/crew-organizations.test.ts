import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

// The captain's asks: "the home animations to group projects by their
// organization", and "instead of this needing two pages, I wonder if we can
// just scale things down and fit more objects on the screen"
// (docs/crew-orbits.md, "Organization groups" and "Project seats").

const sun = (project: string) =>
  document.querySelector<HTMLElement>(`[data-project-sun][aria-label="${project}"]`);
const suns = () => document.querySelectorAll("[data-project-sun]").length;
const light = (project: string) => Number(sun(project)?.style.opacity || 1);
const names = () =>
  [...document.querySelectorAll<HTMLElement>("[data-organization]")].map((el) => el.textContent);
const middle = (element: Element | null) => {
  const box = element?.getBoundingClientRect();
  if (!box) throw new Error("Nothing is drawn there");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const apart = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

test("Twelve projects share one page, and the keyboard on an organization's name lights the three round it", async () => {
  const members = ["billing", "support", "storefront"];
  const others = Array.from({ length: 9 }, (_, i) => `project-${i + 1}`);
  const home = subscribed(
    await seededHome({
      projects: [
        ...members.map((name, i) => ({
          name,
          key: name.slice(0, 3).toUpperCase(),
          crew: [4, 1, 3][i],
          owner: "acme-labs",
        })),
        ...others.map((name, i) => ({
          name,
          key: `P${i + 1}`,
          crew: [8, 4, 2, 1][i % 4],
          ...(i === 0 ? { owner: "sam" } : {}),
        })),
      ],
      organizations: [{ owner: "acme-labs", name: "Acme Labs" }],
    }),
  );
  const bridge = fakeBridge(home);
  await openSize();
  await openWindow(bridge);
  const board = home["inf:tasks:board"];
  if (!board || typeof board === "function") throw new Error("The seeded home read no board");
  bridge.push("inf:tasks", board);
  await expect.poll(suns).toBe(12);
  expect(page.getByRole("button", { name: "Next projects" }).query()).toBeNull();
  await expect.poll(names).toEqual(["Acme Labs"]);

  const name = page.getByRole("button", { name: "Acme Labs", exact: true });
  // The three stand one distance from their ring's middle, nearer it than any other project does.
  await expect
    .poll(() => {
      const points = members.map((id) => middle(sun(id)));
      const center = {
        x: points.reduce((sum, p) => sum + p.x, 0) / 3,
        y: points.reduce((sum, p) => sum + p.y, 0) / 3,
      };
      const reach = points.map((point) => apart(point, center));
      const next = Math.min(...others.map((id) => apart(middle(sun(id)), center)));
      return Math.max(...reach) - Math.min(...reach) < 2 && next > Math.max(...reach);
    })
    .toBe(true);

  sun("billing")?.focus();
  for (let stop = 0; stop < 20 && document.activeElement !== name.element(); stop++)
    await userEvent.keyboard("{Tab}");
  expect(document.activeElement).toBe(name.element());
  await expect
    .poll(() => ({
      members: members.map(light),
      others: others.map(light).every((share) => share < 0.5),
    }))
    .toEqual({ members: [1, 1, 1], others: true });
});
