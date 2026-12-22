import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { SettingRow } from "./settingRows";

const row = (id: string, title: string) =>
  renderToStaticMarkup(<SettingRow id={id} title={title} description="" control={null} />);

/**
 * The ask: "a little fork badge next to settings that belong to our fork only",
 * with a section that is all the fork's marked once on its heading, not on each
 * row.
 */
it("badges a fork-only row, and neither an upstream row nor a row its section's heading marks", () => {
  expect(row("theme-follow", "System Light/Dark")).toContain(">Fork</span>");
  expect(row("crew-labels", "Crew labels")).not.toContain(">Fork</span>");
  expect(row("project-groups", "Project groups")).not.toContain(">Fork</span>");
});
