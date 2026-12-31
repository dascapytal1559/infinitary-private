import { describe, expect, it } from "vitest";
import { CLUSTER_LAYOUT } from "./computers";
import {
  CREW_MODEL_LABEL,
  crewLabelOrder,
  crewModelLabelPlacement,
  crewModelLabelsVisible,
  crewRingOrder,
} from "./modelLabels";
import { CrewOrbit, DEFAULT_ORBIT } from "./orbit";

describe("single active orbit labels", () => {
  it("hides an empty roster and shows any one occupied orbit", () => {
    expect(crewModelLabelsVisible([])).toBe(false);
    expect(crewModelLabelsVisible([{ plane: 0, phase: "orbiting" }])).toBe(true);
    expect(crewModelLabelsVisible([{ plane: 2, phase: "orbiting" }])).toBe(true);
    expect(crewModelLabelsVisible([{ phase: "orbiting" }])).toBe(true);
  });
  it("hides all names as soon as a second orbit appears and restores them on departure", () => {
    const inner = { plane: 0, phase: "orbiting" as const };
    const middle = { plane: 1, phase: "spawning" as const };
    expect(crewModelLabelsVisible([inner, inner])).toBe(true);
    expect(crewModelLabelsVisible([inner, middle])).toBe(false);
    expect(crewModelLabelsVisible([inner, { ...middle, phase: "leaving" }])).toBe(true);
    expect(crewModelLabelsVisible([{ ...inner, phase: "leaving" }])).toBe(false);
  });
  // The captain raised the count from eight (INF-1179) with labels becoming a
  // choice: "actually let's increase the threshold to 12".
  it("hides labels once the one orbit holds more than twelve crew", () => {
    const first = { plane: 0, phase: "orbiting" as const };
    expect(crewModelLabelsVisible(new Array(12).fill(first))).toBe(true);
    expect(crewModelLabelsVisible(new Array(13).fill(first))).toBe(false);
    expect(
      crewModelLabelsVisible([...new Array(12).fill(first), { ...first, phase: "leaving" }]),
    ).toBe(true);
  });
});

describe("crewModelLabelPlacement", () => {
  // The approved plan for short work titles gives each line at most 160 px.
  it("caps text in screen pixels and narrows it at the scaled canvas edge", () => {
    expect(crewModelLabelPlacement({ x: 0, y: 0, size: 25 }, 560, 0.75).width).toBe(160);
    expect(crewModelLabelPlacement({ x: 240, y: 0, size: 25 }, 560, 0.75).width).toBe(44);
    expect(crewModelLabelPlacement({ x: -240, y: 0, size: 25 }, 560, 0.75).width).toBe(44);
  });
});

/** The words' widths of real labels, px, read off a picture of a project group. */
const WIDTHS = [125, 85, 101, 119, 116, 115, 140, 108];
/** A title over a model, px. */
const HEIGHT = 31;
/** A whole turn of the ring at 8 degrees a second, in half-second steps. */
const TURN = Array.from({ length: 90 }, (_, step) => step * 500);

/** A project group's labels as drawn: the real orbit at a group's size, crew seated by the orbit. */
function groupAt(count: number, now: number, ring = 0, wide?: number) {
  const share = CLUSTER_LAYOUT.sizeShare;
  const model = new CrewOrbit(
    0,
    { ...DEFAULT_ORBIT },
    () => 0.5,
    "adaptive",
    (point) => ({
      x: point.x * share,
      y: point.y * share,
      depth: point.depth,
    }),
  );
  for (let i = 0; i < count; i++) model.spawn(`crew-${i}`, "working", 0, true);
  return model.update(now, true).crew.map((frame) => {
    const width = wide ?? WIDTHS[Number(frame.id.slice(5))] ?? 100;
    const at = crewModelLabelPlacement(frame, 0, 1, 1000);
    return {
      id: ring ? `${frame.id}-${ring}` : frame.id,
      ring,
      angle: frame.angle ?? Number.NaN,
      lit: true,
      x: frame.x,
      y: frame.y,
      left: at.x - width / 2,
      right: at.x + width / 2,
      top: at.y - 4 - HEIGHT,
      bottom: at.y - 4,
    };
  });
}

type Label = ReturnType<typeof groupAt>[number];

/** The overlapping pairs standing round the top or the bottom of the ring, left one first. */
function pairsNear(labels: Label[], end: "six" | "twelve") {
  const side = end === "six" ? 1 : -1;
  return labels.flatMap((left) =>
    labels
      .filter(
        (right) =>
          left.x < right.x &&
          Math.abs(left.x + right.x) / 2 < 25 &&
          side * left.y > 0 &&
          side * right.y > 0 &&
          right.left - left.right < 4 &&
          left.top < right.bottom &&
          right.top < left.bottom,
      )
      .map((right) => [left.id, right.id] as const),
  );
}

// The captain: "at six o'clock position we favor the card on the right, and at
// twelve o'clock position, we favor the card on the left".
describe("crewLabelOrder", () => {
  it.each([6, 8])("fronts the right label at six and the left at twelve with %i crew", (count) => {
    const seen = { six: 0, twelve: 0 };
    for (const now of TURN) {
      const labels = groupAt(count, now);
      const order = crewLabelOrder(labels, null);
      for (const [left, right] of pairsNear(labels, "six")) {
        seen.six++;
        expect(order.indexOf(right), `${right} over ${left}`).toBeGreaterThan(order.indexOf(left));
      }
      for (const [left, right] of pairsNear(labels, "twelve")) {
        seen.twelve++;
        expect(order.indexOf(left), `${left} over ${right}`).toBeGreaterThan(order.indexOf(right));
      }
    }
    expect(seen.six).toBeGreaterThan(0);
    expect(seen.twelve).toBeGreaterThan(0);
  });

  it("holds the rule between crew two seats apart, which a crowded ring overlaps too", () => {
    let seen = 0;
    for (const now of TURN) {
      // Titles long enough to be cut, at the most a line may take.
      const labels = groupAt(8, now, 0, CREW_MODEL_LABEL.maxWidthPx);
      const order = crewLabelOrder(labels, null);
      for (const [left, right] of pairsNear(labels, "six")) {
        const apart = [left, right].map(
          (id) => labels.find((label) => label.id === id)?.angle ?? 0,
        );
        // Eight seats stand an eighth of a turn apart, so two seats are a quarter.
        if (Math.abs(Math.cos((apart[0] ?? 0) - (apart[1] ?? 0))) > 0.1) continue;
        seen++;
        expect(order.indexOf(right), `${right} over ${left}`).toBeGreaterThan(order.indexOf(left));
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  // The approved plan: the label further along the turn is in front, wherever
  // on the ring the two overlap. A short window draws the ring smaller under
  // labels of the same size, so they overlap most of the way round.
  it.each([6, 7])("keeps every overlapping pair in order all round with %i crew", (count) => {
    let seen = 0;
    for (const now of TURN) {
      const labels = groupAt(count, now).map((label) => {
        const half = (label.right - label.left) / 2;
        const x = label.x * 0.7;
        const bottom = (label.bottom + 4) * 0.7 - 4;
        const y = label.y * 0.7;
        return { ...label, x, y, left: x - half, right: x + half, top: bottom - HEIGHT, bottom };
      });
      const order = crewLabelOrder(labels, null);
      for (const a of labels)
        for (const b of labels) {
          // Crew travel counterclockwise on screen (y down), so b is ahead of a
          // when turning from a to b goes that way.
          if (a.x * b.y - a.y * b.x >= 0) continue;
          if (a.left - 4 >= b.right || b.left - 4 >= a.right) continue;
          if (a.top >= b.bottom || b.top >= a.bottom) continue;
          seen++;
          expect(order.indexOf(b.id), `${b.id} over ${a.id}`).toBeGreaterThan(order.indexOf(a.id));
        }
    }
    expect(seen).toBeGreaterThan(0);
  });

  // The captain's picked answer to the review: lit labels in front of unlit
  // ones, so a project in focus reads; each light keeps the turn's order.
  it("puts a lit label over an unlit one, and keeps the order between two of a light", () => {
    let seen = 0;
    for (const now of TURN) {
      const drawn = groupAt(8, now);
      for (const [left, right] of pairsNear(drawn, "six")) {
        seen++;
        const order = (unlit: string[]) =>
          crewLabelOrder(
            drawn.map((label) => ({ ...label, lit: !unlit.includes(label.id) })),
            null,
          );
        const lone = order([right]);
        expect(lone.indexOf(left), `lit ${left}`).toBeGreaterThan(lone.indexOf(right));
        const both = order([left, right]);
        expect(both.indexOf(right), `unlit ${right}`).toBeGreaterThan(both.indexOf(left));
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it("puts an earlier group's lit labels over a later group's unlit ones", () => {
    const later = groupAt(6, 0, 1).map((label) => ({ ...label, lit: false }));
    const order = crewLabelOrder([...groupAt(6, 0), ...later], null);
    expect(order.slice(0, 6).every((id) => id.endsWith("-1"))).toBe(true);
    expect(crewLabelOrder([...groupAt(6, 0), ...later], "crew-0-1").at(-1)).toBe("crew-0-1");
  });

  // The captain's picked answer: a label brought to the front while it is pointed at.
  it("puts the label being read in front of every other", () => {
    const labels = groupAt(6, 0);
    const [back] = crewLabelOrder(labels, null);
    expect(crewLabelOrder(labels, back ?? "").at(-1)).toBe(back);
  });

  // The approved plan: where two groups' labels overlap, the later group is in front.
  it("stacks a later group's labels over an earlier group's", () => {
    const order = crewLabelOrder([...groupAt(4, 0, 1), ...groupAt(4, 0, 0)], null);
    expect(order.slice(4).every((id) => id.endsWith("-1"))).toBe(true);
  });

  // The captain's ask: Scratch workers orbiting in the center sit above other projects.
  it("puts the center orbit (home) after every other group so its labels sit on top", () => {
    const rings = crewRingOrder(["home", "project:website", "project:shop"]);
    expect(rings).toEqual(["project:website", "project:shop", "home"]);
    const web = groupAt(4, 0, rings.indexOf("project:website"));
    const shop = groupAt(4, 0, rings.indexOf("project:shop"));
    const scratch = groupAt(4, 0, rings.indexOf("home"));
    const order = crewLabelOrder([...web, ...shop, ...scratch], null);
    const scratchIds = new Set(scratch.map((l) => l.id));
    expect(order.slice(-scratch.length).every((id) => scratchIds.has(id))).toBe(true);
    // A lit other project still sits above an unlit Scratch label, and a read label stays on top.
    const litOrder = crewLabelOrder([...web, ...scratch.map((l) => ({ ...l, lit: false }))], null);
    expect(litOrder.slice(-web.length).every((id) => !scratchIds.has(id))).toBe(true);
    expect(crewLabelOrder([...web, ...scratch], web[0]?.id ?? null).at(-1)).toBe(web[0]?.id);
  });
});
