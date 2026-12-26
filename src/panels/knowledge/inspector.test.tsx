import type { PanelKnowledgeEntry } from "@infinitary/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Inspector } from "./inspector";

// The captain's ask that Markdown is drawn wherever Settings shows it: a crewmate
// saves a finding as an opening line and a list, and its entry shows both.
it("heads a finding by its first line and draws the list under it", () => {
  const entry: PanelKnowledgeEntry = {
    id: "f-round1",
    scope: "captain",
    kind: "finding",
    revision: 1,
    current: 1,
    retired: false,
    title:
      "The courier contract allows these changes:\n- A parcel up to **20 kg**.\n- One later pickup a week.",
    aliases: [],
    explanation: "",
    basis: "observation",
    conditions: "",
    about: [],
    relationship: null,
    standing: "unchecked",
    attention: null,
    author: "the first mate",
    createdAt: 0,
    at: 0,
    connections: [],
    findings: [],
    findingsTotal: 0,
    sources: [],
    checks: [],
    revisions: [],
    olderRevisions: 0,
    relations: [],
    uses: { count: 0, recent: [] },
  };
  const markup = renderToStaticMarkup(
    <Inspector
      selection={{ kind: "finding", id: entry.id }}
      read={{ state: "ready", entry }}
      section="overview"
      onSection={() => {}}
      onSelect={() => {}}
      onShowOnGraph={() => {}}
      onBack={null}
      current={null}
      onAsk={null}
    />,
  );
  expect(markup).toContain(">The courier contract allows these changes:</h3>");
  expect(markup).toContain(
    "<ul><li>A parcel up to <strong>20 kg</strong>.</li><li>One later pickup a week.</li></ul>",
  );
});
