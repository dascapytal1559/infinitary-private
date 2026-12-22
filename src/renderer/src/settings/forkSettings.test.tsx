import type { RepoView } from "@shared/repos";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { MoveRepository } from "./MoveRepository";
import { SettingRow } from "./settingRows";

const row = (id: string, title: string) =>
  renderToStaticMarkup(<SettingRow id={id} title={title} description="" control={null} />);

/**
 * The ask: "a little fork badge next to settings that belong to our fork only",
 * with a section that is all the fork's marked once on its heading, not on each
 * row. The captain then asked for the same on an upstream row the fork changed,
 * starting with "Notify me when first mate needs me".
 */
it("badges a fork-only row, and neither an upstream row nor a row its section's heading marks", () => {
  expect(row("theme-follow", "System Light/Dark")).toContain(">Fork</span>");
  expect(row("notifications", "Notify me when my first mate needs me")).toContain(">Fork</span>");
  expect(row("crew-labels", "Crew labels")).not.toContain(">Fork</span>");
  expect(row("project-groups", "Project groups")).not.toContain(">Fork</span>");
});

/** The captain: "Tag Move repository too, since the fork added a rule preview to it." */
it("badges Move repository, whose rule preview the fork added", () => {
  const html = renderToStaticMarkup(
    <MoveRepository
      repo={{ id: "r1", name: "infinitary-fork" } as RepoView}
      targets={[]}
      ownOffered
      onMoved={() => {}}
    />,
  );
  expect(html).toContain(">Fork</span>");
});
