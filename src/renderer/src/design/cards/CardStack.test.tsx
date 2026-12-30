import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CardStack } from "./CardStack";

// INF-8231 gap 6, the captain's pick "Change the code: the Mac stops after one pass too", as the
// phone's "N new" goes away once it has shown each new card (docs/ios.md, INF-7399).
describe("the pager's unread badge", () => {
  const pager = (props: Parameters<typeof CardStack>[0]) =>
    renderToStaticMarkup(<CardStack count={4} index={3} onNew={() => {}} {...props} />);

  it("presses while a new card besides the shown one is left to show", () => {
    const html = pager({ unreadBefore: 3, unreadCurrent: true, newLeft: true });
    expect(html).toContain("data-card-new");
    expect(html).toContain('aria-label="4 new"');
  });

  it("goes away once each new card besides the shown one was shown, keeping the arrow's dot", () => {
    const html = pager({ unreadBefore: 3, unreadCurrent: true, newLeft: false });
    expect(html).not.toContain("data-card-new");
    expect(html).not.toContain("data-card-unread");
    expect(html).toContain('data-unread-dot="before"');
  });

  it("still counts the shown card alone while its sighting is unconfirmed", () => {
    const html = pager({ unreadCurrent: true, newLeft: false });
    expect(html).not.toContain("data-card-new");
    expect(html).toContain('aria-label="1 new"');
  });

  // The captain, on the plan for new and updated cards (INF-1395): "[2 NEW] chip should
  // distinguish between [1 UPDATED] and [1 NEW]", as a full and a half circle.
  it.each([
    { mix: "new alone", unreadUpdated: 0, name: "3 new", marks: ["new 3"] },
    { mix: "updated alone", unreadUpdated: 3, name: "3 updated", marks: ["updated 3"] },
    {
      mix: "both, new first",
      unreadUpdated: 1,
      name: "2 new, 1 updated",
      marks: ["new 2", "updated 1"],
    },
  ])(
    "draws a mark with its number and is named in words for $mix",
    ({ unreadUpdated, name, marks }) => {
      const unread = { unreadBefore: 2, unreadCurrent: true, unreadUpdated };
      // Pressed over the stack, only read over the list.
      for (const pagerView of ["stack", "list"] as const) {
        const badge = pager({ ...unread, pagerView }).split("data-card-unread")[1] ?? "";
        expect(/aria-label="([^"]*)"/.exec(badge)?.[1]).toBe(name);
        const drawn = badge.matchAll(/data-unread-mark="(\w+)"[^>]*><\/span>([^<]*)</g);
        expect([...drawn].map(([, kind, count]) => `${kind} ${count}`)).toEqual(marks);
      }
    },
  );
});
