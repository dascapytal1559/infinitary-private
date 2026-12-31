import type { PanelKnowledgeDirectionRow, PanelProps } from "@infinitary/contracts";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import KnowledgeBrowser from "../../src/panels/knowledge/cards/browser";

/**
 * The phone's Settings → Knowledge page lists each rule on two lines, its
 * title, then who reads it, where it was set from and the model it names,
 * as the desktop's Settings → Knowledge rows do (INF-598's goal; docs/ios.md, "Knowledge in
 * Settings").
 *
 * Layer: the browser card the phone draws, with no split as the phone gives
 * it, and its reads as the core answers them.
 */

const ROWS: PanelKnowledgeDirectionRow[] = [
  {
    id: "secrets-storage",
    kind: "direction",
    title: "Keep secrets in Secrets",
    text: "Keep new secrets in Infinitary's Secrets, never in a file or a command line.",
    scope: "everywhere",
    scopeName: "Everywhere",
    origin: "captain-turn",
    authority: "instruction",
    revision: 2,
    updatedAt: Date.parse("2026-12-01T11:00:00Z"),
    heard: { from: "card", card: "card-3f1a-secrets", title: "Where new secrets go" },
  },
  {
    id: "harbor-release",
    kind: "direction",
    title: "Approve each Harbor release",
    text: "Do not publish a Harbor release until I approve its release card.",
    scope: "3f9a0c12",
    scopeName: "harbor",
    origin: "captain-turn",
    authority: "instruction",
    revision: 1,
    updatedAt: Date.parse("2026-12-01T10:00:00Z"),
    heard: { from: "turn" },
    model: "google-antigravity/gemini-4-neon",
  },
  {
    id: "plain-words",
    kind: "direction",
    text: "Write every card in plain words, with no technical terms.",
    scope: "captain",
    scopeName: "First mate only",
    origin: "captain-turn",
    authority: "instruction",
    revision: 1,
    updatedAt: Date.parse("2026-11-20T09:00:00Z"),
  },
  {
    id: "dock-tests",
    kind: "direction",
    title: "Run dock's journeys before merging",
    text: "Run the dock journeys on a pull request that touches its sync code.",
    scope: "b84e77d0",
    scopeName: "dock",
    origin: "crewmate-report:INF-212",
    authority: "advice",
    revision: 1,
    updatedAt: Date.parse("2026-11-28T15:30:00Z"),
  },
];

const COLLECTIONS = [
  { scope: "captain", name: "", private: true, concepts: 0, findings: 0, directions: 1 },
  { scope: "b84e77d0", name: "dock", private: false, concepts: 0, findings: 0, directions: 1 },
  { scope: "3f9a0c12", name: "harbor", private: false, concepts: 0, findings: 0, directions: 1 },
];

let mounted: { host: HTMLElement; root: Root } | null = null;

afterEach(() => {
  mounted?.root.unmount();
  mounted?.host.remove();
  mounted = null;
});

function mountPhonePage(): HTMLElement {
  document.documentElement.lang = "en";
  const host = document.createElement("div");
  // An iPhone's Settings card is 393 points wide.
  host.style.width = "393px";
  host.style.height = "760px";
  document.body.append(host);
  const root = createRoot(host);
  mounted = { host, root };
  const reads = {
    subscribe: (name: string, ...rest: unknown[]) => {
      const listener = rest.find((each) => typeof each === "function") as (v: unknown) => void;
      if (name === "knowledge.directions")
        queueMicrotask(() =>
          listener({ state: "ready", scope: "all", rows: ROWS, total: ROWS.length, page: 0 }),
        );
      if (name === "knowledge.collections")
        queueMicrotask(() => listener({ state: "ready", collections: COLLECTIONS }));
      return () => {};
    },
  };
  const props = {
    reads,
    card: { kept: { tab: "directions" }, keep: async () => {} },
    point: { draft: () => {} },
    view: {},
  } as unknown as PanelProps;
  flushSync(() => root.render(<KnowledgeBrowser {...props} />));
  return host;
}

const lines = (host: HTMLElement) =>
  [...host.querySelectorAll("[data-knowledge-list='directions'] [data-knowledge-row]")].map((row) =>
    [...row.querySelectorAll(".fm-kb-row-main > span")].map((line) => line.textContent ?? ""),
  );

test("each rule on the phone's page reads its title, who reads it, where it was set from and its model", async () => {
  const host = mountPhonePage();
  await expect.poll(() => lines(host).length).toBe(4);
  expect(lines(host)).toEqual([
    ["Keep secrets in Secrets", "Everywhere\u2003Card"],
    ["Approve each Harbor release", "harbor\u2003Message\u2003gemini-4-neon"],
    ["Write every card in plain words, with no technical terms.", "First mate only\u2003Earlier"],
    ["Run dock's journeys before merging", "dock\u2003Crewmate report\u2003INF-212"],
  ]);
});
