import { awayWord, type DeviceView } from "@shared/devices";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * INF-675's Design C, as the captain approved it: Settings → Appearance's
 * Group crew animation gains By computer and project, and choosing it, here
 * from the keyboard, seats the other computer's crew in a wing named for that
 * computer, with a sun for each project on each computer that runs it;
 * resting on a sun keeps both of its project's suns lit and dims the rest
 * (docs/crew-orbits.md, "By computer and project"). An away computer keeps its
 * wing, named with the away word, and every sun and mark in it: the ask was
 * that a computer going offline must not move or change Home's layout. The
 * captain's ask on INF-678: each computer's name stands in the middle of its
 * orbit with a picture of a computer, and the first mate's computer has no
 * name.
 *
 * INF-897, the captain's ask: "mac mini worker animation also needs groups
 * same way zm4's firstmates animation". Each computer rings the organization
 * whose two projects it runs, and Tab to a wing's mark lights those projects.
 *
 * INF-1714: a computer with a chosen picture shows it in the box's place, close
 * above its name, and clearing it brings the box back (docs/crew-orbits.md, "A
 * computer's picture").
 */

const MINI: DeviceView = {
  id: "mini",
  kind: "mac",
  name: "Mac mini",
  pairedAt: 1_700_000_000_000,
  onThisMac: false,
  inReach: true,
  seenAt: 1_700_000_100_000,
  tasks: 3,
  runs: [],
};
const projects = [
  { id: "repo-web", name: "Website", key: "WEB" },
  { id: "repo-shop", name: "Shop", key: "SHP" },
  { id: "repo-docs", name: "Docs", key: "DOC" },
];
const crew = [
  { id: "web-1", title: "Homepage hero layout", project: "repo-web", device: null },
  { id: "web-2", title: "Footer contrast check", project: "repo-web", device: null },
  { id: "shop-1", title: "Checkout tax rounding", project: "repo-shop", device: null },
  { id: "scratch-1", title: "Release notes draft", project: null, device: null },
  { id: "web-3", title: "Image compression run", project: "repo-web", device: "mini" },
  { id: "docs-1", title: "API reference pass", project: "repo-docs", device: "mini" },
  { id: "docs-2", title: "Search index rebuild", project: "repo-docs", device: "mini" },
];

const named = (id: string) =>
  document.querySelector<HTMLElement>(`[data-computer-cluster="${id}"]`)?.textContent ?? null;
const clusterIds = () =>
  [...document.querySelectorAll<HTMLElement>("[data-computer-cluster]")].map(
    (cluster) => cluster.dataset.computerCluster,
  );
const pictured = (id: string) =>
  document.querySelector(`[data-computer-cluster="${id}"][data-centered] svg`) !== null;
const sunsOf = (key: string) =>
  [...document.querySelectorAll<HTMLElement>("[data-project-sun]")]
    .filter((sun) => sun.textContent === key)
    .map((sun) => sun.dataset.computerCluster);
const sunsNamed = (key: string) =>
  [...document.querySelectorAll<HTMLElement>("[data-project-sun]")].filter(
    (sun) => sun.textContent === key,
  );
const light = (sun: HTMLElement) => Number(sun.style.opacity || 1);
const inWindow = (sun: HTMLElement) => {
  const { left, top, right, bottom } = sun.getBoundingClientRect();
  return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight;
};
const taskNames = () =>
  [...document.querySelectorAll<HTMLElement>(".fm-crew-label-words")].map(
    (words) => words.textContent,
  );
const miniTasks = crew.filter((c) => c.device === "mini").map((c) => c.title);

test("choosing By computer and project from the keyboard seats the Mac mini's crew in its own named wing, with a sun for each project on each computer", async () => {
  const home = subscribed(
    await seededHome({ grouping: "computer", deviceId: "mini", projects, crew }),
  );
  const bridge = fakeBridge(home);
  let listed = [MINI];
  bridge.answer("inf:devices:list", () => listed);
  // The first mate's computer keeps what the window saves (src/core/storage/settingsStore.test.ts owns that).
  bridge.answer("inf:settings:appearance:set", (look) => look);
  await openSize();
  await openWindow(bridge);
  const board = home["inf:tasks:board"];
  if (!board || typeof board === "function") throw new Error("the home has no board");
  bridge.push("inf:tasks", board);
  await expect
    .poll(() => named("mini"), { message: "the Mac mini's cluster", timeout: 30_000 })
    .toBe("Mac mini");
  expect(sunsOf("WEB"), "by computer, no project has a sun").toEqual([]);
  expect(clusterIds(), "only the Mac mini is named").toEqual(["mini"]);
  expect(pictured("mini"), "the Mac mini's name stands under its picture").toBe(true);

  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Appearance", exact: true }));
  const pill = (value: string) =>
    document.querySelector<HTMLInputElement>(`input[name="crew-grouping"][value="${value}"]`);
  await expect
    .poll(() => pill("computer")?.checked, { message: "By computer is chosen" })
    .toBe(true);
  pill("computer")?.focus();
  // The arrows move the choice; going back from the first pill reaches the last.
  await userEvent.keyboard("{ArrowLeft}");
  await expect
    .poll(() => pill("computer-project")?.checked, { message: "By computer and project is chosen" })
    .toBe(true);
  expect(bridge.requests("inf:settings:appearance:set").at(-1)?.[0]?.crewGrouping).toBe(
    "computer-project",
  );
  await userEvent.keyboard("{Escape}");

  await expect
    .poll(() => named("wing:mini"), { message: "the Mac mini's wing", timeout: 10_000 })
    .toBe("Mac mini");
  expect(named("mini"), "the Mac mini's own cluster is gone").toBeNull();
  expect(pictured("wing:mini"), "its wing rings its picture").toBe(true);
  // Each cluster names its crew by the home rule (docs/crew-orbits.md), a wing's project groups too.
  await expect
    .poll(taskNames, { message: "the Mac mini's crew show their task names" })
    .toEqual(expect.arrayContaining(miniTasks));
  await expect.poll(() => sunsOf("WEB").length).toBe(2);
  expect(new Set(sunsOf("WEB")).size, "one Website sun on each computer").toBe(2);
  expect(sunsOf("DOC"), "Docs runs only on the Mac mini").toHaveLength(1);
  expect(sunsOf("SHP"), "Shop runs only here").toEqual(["project:proj-repo-shop"]);

  // The new seats appear before the stage has eased into its new fit, with
  // the Mac mini's suns still past the window's edge: focusing one then
  // scrolls the stage, and a scroll lets a rest go (src/renderer/src/plugins/point/PeekSummary.tsx).
  await expect
    .poll(() => sunsNamed("WEB").every(inWindow), { message: "the stage has eased into its fit" })
    .toBe(true);
  // A focused sun rests as a pointed one does (tests/browser/crew-project-rest.test.ts owns reaching it by Tab).
  sunsNamed("WEB")[0]?.focus();
  await expect
    .poll(() => ({
      website: sunsNamed("WEB").map(light),
      others: [...sunsNamed("SHP"), ...sunsNamed("DOC")].every((sun) => light(sun) < 1),
    }))
    .toEqual({ website: [1, 1], others: true });
  (document.activeElement as HTMLElement).blur();

  // All three in one organization: this computer runs Website and Shop, the
  // Mac mini Website and Docs.
  bridge.push("inf:tasks", {
    ...board,
    seq: board.seq + 1,
    projects: board.projects.map((project) => ({
      ...project,
      organization: { id: "github.com/acme-labs", name: "acme-labs" },
    })),
  });
  const marks = () => [...document.querySelectorAll<HTMLElement>("[data-organization]")];
  await expect
    .poll(() => marks().map((mark) => mark.getAttribute("aria-label")))
    .toEqual(["acme-labs", "acme-labs"]);
  const minis = () => marks().find((mark) => mark.dataset.organization?.includes("mini"));
  await expect
    .poll(
      () => {
        const mark = minis()?.getBoundingClientRect();
        const svg = document
          .querySelector('[data-computer-cluster="wing:mini"] svg')
          ?.getBoundingClientRect();
        if (!mark || !svg) return "not drawn";
        const apart =
          mark.right < svg.left ||
          mark.left > svg.right ||
          mark.bottom < svg.top ||
          mark.top > svg.bottom;
        return apart ? "clear" : "covered";
      },
      { message: "the mark stands clear of the Mac mini's picture" },
    )
    .toBe("clear");
  sunsNamed("WEB")[0]?.focus();
  for (let stop = 0; stop < 40 && document.activeElement !== minis(); stop++)
    await userEvent.keyboard("{Tab}");
  expect(document.activeElement, "Tab reaches the Mac mini's mark").toBe(minis());
  await expect
    .poll(() => ({
      members: [...sunsNamed("WEB"), ...sunsNamed("DOC")].map(light),
      shop: sunsNamed("SHP").every((sun) => light(sun) < 1),
    }))
    .toEqual({ members: [1, 1, 1], shop: true });
  (document.activeElement as HTMLElement).blur();

  const seated = () => ({
    suns: [...document.querySelectorAll<HTMLElement>("[data-project-sun]")]
      .map((sun) => sun.dataset.computerCluster)
      .sort(),
    marks: marks()
      .map((mark) => mark.dataset.organization)
      .sort(),
  });
  const online = seated();
  expect(online.suns, "Website and Docs on the Mac mini, Website and Shop here").toHaveLength(4);
  expect(online.marks).toHaveLength(2);
  listed = [{ ...MINI, inReach: false }];
  bridge.push("inf:devices", listed);
  const wing = () => document.querySelector<HTMLElement>('[data-computer-cluster="wing:mini"]');
  await expect
    .poll(() => wing()?.getAttribute("data-computer-reachable"), { message: "the wing is away" })
    .toBe("false");
  expect(wing()?.textContent?.toLowerCase()).toContain(awayWord(false).toLowerCase());
  expect(pictured("wing:mini"), "the away wing keeps its picture").toBe(true);
  expect(seated(), "every sun and mark stays while the Mac mini is away").toEqual(online);

  // A square picture, as the home keeps it: a wide laptop with clear room above and below.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("no canvas");
  pen.fillStyle = "tomato";
  pen.fillRect(0, 51, 256, 154);
  const png = canvas.toDataURL("image/png").split(",")[1] ?? "";
  bridge.answer("inf:devices:picture", () => ({ png }));
  listed = [{ ...MINI, picture: "a".repeat(64) }];
  bridge.push("inf:devices", listed);
  const photo = () => {
    const box = wing()?.querySelector("img")?.getBoundingClientRect();
    return box && { width: Math.round(box.width), height: Math.round(box.height) };
  };
  await expect
    .poll(photo, { message: "the chosen picture, its clear edges trimmed" })
    .toEqual({ width: 52, height: 31 });
  expect(pictured("wing:mini"), "the picture takes the box's place").toBe(false);
  expect(named("wing:mini")).toBe("Mac mini");
  listed = [MINI];
  bridge.push("inf:devices", listed);
  await expect.poll(() => pictured("wing:mini"), { message: "the box is back" }).toBe(true);
  expect(photo()).toBeUndefined();
});
