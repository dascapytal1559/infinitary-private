import type { Card } from "@shared/cards";
import * as m from "@shared/i18n/messages.generated";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CARD_MAX_HEIGHT } from "../../design/cards/ResponseCard";
import { CardList, CardListHead, rowMark } from "./CardList";

const sampleCard = (id: string, title: string): Card => ({
  id,
  title,
  body: `<p>${title}</p>`,
  author: "crewmate",
  meta: "crewmate",
  taskId: `task-${id}`,
  priority: 20,
  status: "ready",
  actions: [{ id: "yes", label: "Approve", default: true }],
  createdAt: Date.UTC(2026, 11, 5, 12, 0),
});

// INF-9455, the captain's ask and choice A ("One dot, working wins"): one dot
// on the left of each list row, orange while its crewmate works, else blue
// while unread, keeping the unread title bright and bold either way.
describe("CardList working and unread dot", () => {
  it("picks working over unread for a row's left dot", () => {
    expect(rowMark(true, false)).toBe("working");
    expect(rowMark(false, true)).toBe("unread");
    expect(rowMark(true, true)).toBe("working");
    expect(rowMark(false, false)).toBe("none");
  });

  it("renders the busy StatusDot with its label and keeps unread title weight when both apply", () => {
    const entries = [
      sampleCard("c-work", "Working row"),
      sampleCard("c-unread", "Unread row"),
      sampleCard("c-both", "Working and unread row"),
      sampleCard("c-neither", "Idle read row"),
    ];
    const html = renderToStaticMarkup(
      <CardList
        entries={entries}
        aside={[]}
        lit={0}
        unreadIds={["c-unread", "c-both"]}
        workingIds={["c-work", "c-both"]}
        width={800}
        resting
        onLight={() => {}}
        onOpen={() => {}}
        onPutAside={() => {}}
        onPutAllAside={() => {}}
        onDone={() => {}}
        onBringBack={() => {}}
      />,
    );

    const rowHtml = (id: string) => {
      const marker = html.indexOf(`data-list-row-id="${id}"`);
      expect(marker).toBeGreaterThan(-1);
      const start = html.lastIndexOf("<div ", marker);
      const next = html.indexOf("<div ", marker);
      return next === -1 ? html.slice(start) : html.slice(start, next);
    };

    const workRow = rowHtml("c-work");
    expect(workRow).toContain('data-list-row-dot="working"');
    expect(workRow).toContain('data-tone="busy"');
    expect(workRow).toContain(`aria-label="${m.uiCardListWorking()}"`);
    expect(workRow).toContain("aria-describedby=");
    expect(workRow).not.toContain('data-list-row-dot="unread"');

    const unreadRow = rowHtml("c-unread");
    expect(unreadRow).toContain('data-list-row-dot="unread"');
    expect(unreadRow).not.toContain('data-list-row-dot="working"');
    expect(unreadRow).toContain("font-weight:500");

    const bothRow = rowHtml("c-both");
    expect(bothRow).toContain('data-list-row-dot="working"');
    expect(bothRow).toContain('data-tone="busy"');
    expect(bothRow).not.toContain('data-list-row-dot="unread"');
    expect(bothRow).toContain("data-list-row-new");
    expect(bothRow).toContain("font-weight:500");

    const neitherRow = rowHtml("c-neither");
    expect(neitherRow).not.toContain("data-list-row-dot=");
    expect(neitherRow).not.toContain("aria-describedby=");
  });
});

// The captain, on the plan for new and updated cards (INF-1395): "new as a full
// circle still, and update it as a half circle".
describe("CardList new and updated rows", () => {
  it("draws the half circle, named Updated, for an unread card seen before, and the dot for a new one", () => {
    const html = renderToStaticMarkup(
      <CardList
        entries={[
          { ...sampleCard("c-new", "Never seen"), seen: false },
          { ...sampleCard("c-updated", "Changed since it was read"), seen: true },
          { ...sampleCard("c-read", "Read"), seen: true },
        ]}
        aside={[]}
        lit={0}
        unreadIds={["c-new", "c-updated"]}
        width={800}
        resting
        onLight={() => {}}
        onOpen={() => {}}
        onPutAside={() => {}}
        onPutAllAside={() => {}}
        onDone={() => {}}
        onBringBack={() => {}}
      />,
    );
    const [, fresh = "", updated = "", read = ""] = html.split("data-list-row-id=");
    const marks = (row: string) =>
      [...row.matchAll(/data-unread-mark="(\w+)"/g)].map(([, kind]) => kind);
    expect(marks(fresh)).toEqual(["new"]);
    expect(marks(updated)).toEqual(["updated"]);
    expect(updated).toContain('aria-label="Updated"');
    expect(marks(read)).toEqual([]);
  });
});

// The captain's plan for one level on every card: a row reads Decision or Note
// whoever wrote its card, and the chevrons beside the chip say how urgent.
describe("CardList kind chips and levels", () => {
  it("draws each row's kind and its card's level, three chevrons for a Disaster, two for Urgent and one for High", () => {
    const entries: Card[] = [
      {
        ...sampleCard("c-disaster", "The price service is down"),
        author: "firstmate",
        priorityCard: true,
        level: "urgent",
      },
      {
        ...sampleCard("card-fm-auth", "Your first mate needs you to sign in again"),
        author: "host",
        level: "high",
      },
      { ...sampleCard("card-project-change-t1", "Change website?"), author: "host" },
      { ...sampleCard("c-note", "The export is ready"), actions: [], level: "front" },
    ];
    const html = renderToStaticMarkup(
      <CardList
        entries={entries}
        aside={[]}
        lit={0}
        unreadIds={[]}
        width={800}
        resting
        onLight={() => {}}
        onOpen={() => {}}
        onPutAside={() => {}}
        onPutAllAside={() => {}}
        onDone={() => {}}
        onBringBack={() => {}}
      />,
    );
    const rows = html.split("data-list-row-id=").slice(1);
    const read = (row: string) => {
      const [, chip, words] =
        row.match(/font-weight:500;color:(var\([^)]*\))[^>]*><span[^>]*><\/span>([^<]*)</) ?? [];
      const mark = row.match(/<span[^>]*data-card-level.*?<\/svg>/)?.[0] ?? "";
      const [, name] = mark.match(/aria-label="([^"]*)"/) ?? [];
      const [, color] = mark.match(/color:(var\([^)]*\))/) ?? [];
      return [words, chip, name, color, mark.match(/<path /g)?.length ?? 0];
    };
    expect(rows.map(read)).toEqual([
      ["Decision", "var(--accent)", "Disaster", "var(--danger)", 3],
      ["Decision", "var(--accent)", "Urgent", "var(--warn)", 2],
      ["Decision", "var(--accent)", undefined, undefined, 0],
      ["Note", "var(--fg-2)", "High", "var(--fg-2)", 1],
    ]);
  });
});

// The captain's ask (INF-9496): add a title bar ("Waiting on you") to the
// resting card list with a top-right put-aside button that minimizes all cards.
describe("CardList title bar", () => {
  it("renders the Waiting on you title and Put every card aside button before the rows", () => {
    const html = renderToStaticMarkup(
      <CardList
        entries={[
          sampleCard("c-1", "Approve the outline for the setup guide"),
          sampleCard("c-2", "Ship the rate limit fix today?"),
        ]}
        aside={[]}
        lit={0}
        unreadIds={["c-1"]}
        width={800}
        resting
        minimizeAllKeys={{
          keys: "⌥⇧⌘M",
          "aria-keyshortcuts": "Alt+Shift+Meta+M",
          "data-key-command": "cards.minimize-all",
        }}
        onLight={() => {}}
        onOpen={() => {}}
        onPutAside={() => {}}
        onPutAllAside={() => {}}
        onDone={() => {}}
        onBringBack={() => {}}
      />,
    );

    expect(html).toContain(`data-card-list-title=""`);
    expect(html).toContain(`>${m.uiCardListTitle()}<`);
    expect(html).toContain(`data-card-list-put-all-aside=""`);
    expect(html).toContain(`aria-label="${m.uiCardPutEveryCardAside()}"`);
    expect(html).toContain(`aria-description="${m.uiCardPutEveryCardAsideRest()}"`);
    expect(html).toContain('aria-keyshortcuts="Alt+Shift+Meta+M"');
    expect(html).toContain('data-key-command="cards.minimize-all"');
    expect(html).toContain(`max-height:min(60vh, 528px, ${CARD_MAX_HEIGHT})`);
    expect(html.indexOf("data-card-list-put-all-aside")).toBeLessThan(
      html.indexOf('role="listbox"'),
    );
  });

  it("calls onPutAllAside once per click on the head minus without opening a row", () => {
    const onPutAllAside = vi.fn();
    const onOpen = vi.fn();
    const head = CardListHead({
      minimizeAllKeys: {
        keys: "⌥⇧⌘M",
        "aria-keyshortcuts": "Alt+Shift+Meta+M",
        "data-key-command": "cards.minimize-all",
      },
      onPutAllAside,
    }) as ReactElement<{ children: [ReactElement, ReactElement<{ onClick: () => void }>] }>;

    const button = head.props.children[1];
    button.props.onClick();
    expect(onPutAllAside).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });
});
