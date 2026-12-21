import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

// The captain's asks: "the home animations to group projects by their
// organization", and "instead of this needing two pages, I wonder if we can
// just scale things down and fit more objects on the screen"
// (docs/crew-orbits.md, "Project groups" and "Project seats").

const sun = (project: string) =>
  document.querySelector<HTMLElement>(`[data-project-sun][aria-label="${project}"]`);
const suns = () => document.querySelectorAll("[data-project-sun]").length;
const light = (project: string) => Number(sun(project)?.style.opacity || 1);
const names = () =>
  [...document.querySelectorAll("[data-organization]")].map((el) => el.getAttribute("aria-label"));
const middle = (element: Element | null) => {
  const box = element?.getBoundingClientRect();
  if (!box) throw new Error("Nothing is drawn there");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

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
  // The three stand one distance from the group's icon in their ring's middle, along
  // the crew's own plane, which tilts 42 degrees and leans -0.42 rad; every other
  // project stands farther out.
  await expect
    .poll(() => {
      const center = middle(name.element());
      const out = (id: string) => {
        const { x, y } = middle(sun(id));
        const [dx, dy] = [x - center.x, y - center.y];
        return Math.hypot(
          dx * Math.cos(-0.42) + dy * Math.sin(-0.42),
          (dy * Math.cos(-0.42) - dx * Math.sin(-0.42)) / Math.cos((42 * Math.PI) / 180),
        );
      };
      const reach = members.map(out);
      const next = Math.min(...others.map(out));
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
