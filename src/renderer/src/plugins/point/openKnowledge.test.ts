import { parsePluginManifest } from "@shared/plugins/manifest";
import { afterEach, beforeEach, expect, it } from "vitest";
import { knowledgeAsk } from "../../../../panels/knowledge/place";
import { useShellStore } from "../../app/store";
import { resetShell } from "../../app/storeTestKit";
import { sidePanelBinding } from "../contributions";
import { pluginHost } from "../host";
import { createPanelSource } from "../panelSource";
import { KNOWLEDGE_PANEL, openKnowledgeDirection, openKnowledgeEntry } from "./openKnowledge";

/**
 * docs/knowledge.md, "References in an answer" and "Directions a card names":
 * a link opens Settings → Knowledge on what it names.
 */

const nothing = () => {};
let unregister = nothing;

beforeEach(() => {
  resetShell();
  unregister = pluginHost.registerPlugin(
    parsePluginManifest({
      id: "knowledge-here",
      name: "Knowledge",
      version: "1.0.0",
      contributes: {
        sidePanels: [
          {
            id: KNOWLEDGE_PANEL,
            title: "Knowledge",
            preferredPlacement: { x: "right", y: "top" },
            order: 100,
          },
        ],
      },
      capabilities: {},
    }),
    {
      sidePanels: {
        [KNOWLEDGE_PANEL]: sidePanelBinding({
          source: createPanelSource<string>(KNOWLEDGE_PANEL).source,
          Body: () => null,
        }),
      },
    },
  );
});
afterEach(() => {
  unregister();
  resetShell();
});

/** What Settings → Knowledge opens on, read as the page reads it. */
const askedFor = () => {
  const item = useShellStore.getState().settingsItem;
  return item?.section === "knowledge" ? knowledgeAsk(item.item) : null;
};

it("opens Settings → Knowledge on the entry or the direction a link names", () => {
  expect(openKnowledgeEntry({ id: "f-abc123", scope: "repo-harbor", revision: 2 })).toBe(true);
  expect(askedFor()).toEqual({ entry: "f-abc123", focus: "inspector", revision: 2 });
  expect(openKnowledgeDirection("d-k0ymxe")).toBe(true);
  expect(askedFor()).toEqual({ direction: "d-k0ymxe", focus: "inspector", scope: "all" });
});

it("opens nothing for a direction id no direction can have", () => {
  expect(openKnowledgeDirection("Not An Id")).toBe(false);
  expect(askedFor()).toBeNull();
});
