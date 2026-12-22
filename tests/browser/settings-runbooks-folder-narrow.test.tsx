import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openWindow } from "./window";

/**
 * INF-725, filed from INF-701's fix: Open your runbooks folder opens the
 * folder in a Settings page under 720 px wide even while Find holds words,
 * which keep a narrow list page's overview, and its Open folder, out of
 * sight (docs/renderer.md, "List pages").
 *
 * Layer: the real window, since whether the page has room for both sides is
 * the browser's own measure. Data: the fresh home's built-in runbooks.
 */

const rows = () =>
  [...document.querySelectorAll("[data-list-group] [data-list-row] [data-list-name]")].map(
    (name) => name.textContent,
  );

test("Open your runbooks folder opens the folder in a narrow window while Find holds words", async () => {
  const bridge = fakeBridge({ ...freshHome(), "inf:app:open-runbook-folder": { ok: true } });
  // 820 px of window leaves the page under 720 px, so it shows one side at a time.
  await page.viewport(820, 700);
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Runbooks", exact: true }));
  await expect
    .poll(() => document.querySelector("[data-list-page='runbooks'][data-narrow]"))
    .not.toBeNull();

  await userEvent.type(
    page.getByRole("searchbox", { name: /^Find in \d+ runbooks$/ }),
    "heartbeat",
  );
  await expect.poll(rows).toEqual(["Heartbeat"]);

  const { runWindowCommand } = await import("../../src/renderer/src/app/shellCommands");
  expect(runWindowCommand("runbooks.open-folder", "command-search")).toBe(true);
  // The personal folder, the one Open folder opens (window API's openRunbooksFolder).
  await expect
    .poll(() => bridge.requests("inf:app:open-runbook-folder"))
    .toEqual([[{ kind: "personal" }]]);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
