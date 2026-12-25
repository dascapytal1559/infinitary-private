import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

const sun = (project: string) =>
  document.querySelector<HTMLElement>(`[data-project-sun][aria-label="${project}"]`);
const middle = (element: Element | null) => {
  const box = element?.getBoundingClientRect();
  if (!box) throw new Error("Nothing is drawn there");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const apart = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

// The approved plan for the tilted rings: "Everything slows to a tenth near an
// icon and stops while you rest on one", by the pointer or by Tab. The project
// rings themselves never turn.
test("The project rings hold still, and the crew stop while the pointer or the keyboard rests on a project or its group", async () => {
  const home = subscribed(
    await seededHome({
      projects: [
        { name: "billing", key: "BIL", crew: 2, owner: "acme-labs" },
        { name: "support", key: "SUP", crew: 2, owner: "acme-labs" },
        { name: "storefront", key: "SHOP", crew: 1 },
      ],
    }),
  );
  const bridge = fakeBridge(home);
  await openSize();
  await openWindow(bridge);
  const board = home["inf:tasks:board"];
  if (!board || typeof board === "function") throw new Error("The seeded home read no board");
  bridge.push("inf:tasks", board);
  await expect.poll(() => document.querySelectorAll("[data-project-sun]").length).toBe(3);
  const group = () => document.querySelector<HTMLElement>("[data-organization]");
  await expect.poll(group).not.toBeNull();
  /** How far the three projects move in a third of a second, px. */
  const travel = async () => {
    const at = () => ["billing", "support", "storefront"].map((id) => middle(sun(id)));
    const was = at();
    await new Promise((resolve) => setTimeout(resolve, 333));
    return at().reduce((sum, point, i) => sum + apart(point, was[i] ?? point), 0);
  };
  const point = async (at: { x: number; y: number }) =>
    userEvent.hover(document.documentElement, { position: at, force: true });
  const away = { x: 4, y: 4 };
  /** How fast the crew travel, times normal. */
  const pace = () =>
    Number(document.querySelector<HTMLElement>("[data-stage-rate]")?.dataset.stageRate);

  await expect.poll(pace).toBeGreaterThan(0.5);
  // The projects glide to their seats as the board lands, then keep them.
  await expect.poll(travel).toBe(0);
  expect(await travel()).toBe(0);
  for (const rested of [() => sun("storefront"), group]) {
    await point(middle(rested()));
    await expect.poll(pace).toBe(0);
    await point(away);
    await expect.poll(pace).toBeGreaterThan(0.5);
  }
  sun("storefront")?.focus();
  for (const rested of ["storefront", "acme-labs"]) {
    for (let stop = 0; stop < 8 && document.activeElement?.ariaLabel !== rested; stop++)
      await userEvent.keyboard("{Tab}");
    expect(document.activeElement?.ariaLabel).toBe(rested);
    await expect.poll(pace).toBe(0);
  }
  (document.activeElement as HTMLElement).blur();
  await expect.poll(pace).toBeGreaterThan(0.5);
});
