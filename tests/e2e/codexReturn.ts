// The fork's Codex sign-in that ends when the browser comes back to this Mac, kept apart from
// device-sign-ins.spec.ts, which is upstream's, so that file stays inside the size limit.
import { get } from "node:http";
import { createServer as createNetServer } from "node:net";
import { expect, type Page } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";

/**
 * What a browser on this Mac gets back from an address. The test's own
 * `fetch` answers for the providers, so the browser asks with `node:http`.
 */
function browserReturns(address: string): Promise<{ status: number; page: string }> {
  return new Promise((resolve, reject) => {
    get(address, (response) => {
      let page = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => {
        page += chunk;
      });
      response.on("end", () => resolve({ status: response.statusCode ?? 0, page }));
    }).on("error", reject);
  });
}

/**
 * The loopback addresses of `port` another program on this Mac listens at.
 * An address this Mac does not have, as `::1` in a container without IPv6,
 * is no one's.
 */
async function heldElsewhere(port: number): Promise<string[]> {
  const held: string[] = [];
  for (const host of ["127.0.0.1", "::1"]) {
    const taken = await new Promise<boolean>((resolve) => {
      const probe = createNetServer();
      probe.once("error", (error: NodeJS.ErrnoException) => resolve(error.code === "EADDRINUSE"));
      probe.listen(port, host, () => probe.close(() => resolve(false)));
    });
    if (taken) held.push(host);
  }
  return held;
}

/**
 * Upstream issue #1021: a Codex sign-in for another computer ends on a
 * refused localhost:1455 page, and the address had to be pasted back.
 * Codex fixes that port, so this needs localhost:1455 free on this Mac: no
 * other application-lane file listens there, and the spec's tests run in
 * one worker. Two copies run at once, as --repeat-each or two checkouts'
 * runs on one Mac can, take it from each other, and the copy that loses
 * fails later as a refused or cut request, so the port is checked first.
 */
export async function codexFinishesOnReturn(
  page: Page,
  computer: {
    deviceId: string;
    who: string;
    /** The share of the Codex allowance the stand-in reports as used. */
    used: number;
    /** Opens the computer's sign-ins and records what the app opens. */
    open: () => Promise<void>;
    /** The address the browser comes back to from the link the app opened. */
    endsOn: () => Promise<string>;
  },
): Promise<void> {
  const there = { who: computer.who };
  expect(
    await heldElsewhere(1455),
    "another program on this Mac listens at localhost:1455, which this test needs free",
  ).toEqual([]);
  await computer.open();
  const group = page.locator(`[data-device-sign-ins="${computer.deviceId}"]`);
  await group.locator('[data-connect-provider="openai-codex"]').click();
  const codex = group.locator('[data-sign-in-step="openai-codex"]');
  await codex.getByRole("button", { name: m.accountsConnectBrowser(), exact: true }).click();
  // This Mac listens where the browser comes back, so the step says that
  // computer finishes the sign-in; the box stays for a page that cannot be reached.
  await expect(
    codex.getByText(m.settingsDevicesSignInsPasteBackHere({ who: there.who }), { exact: true }),
  ).toBeVisible();
  await expect(codex.getByLabel(`The address for ${there.who}`)).toBeVisible();
  await codex.getByRole("button", { name: "Open the link", exact: true }).click();
  const endsOn = await computer.endsOn();
  expect(new URL(endsOn).host).toBe("localhost:1455");

  // A return that is not this sign-in's is turned away and passes nothing on.
  const stray = new URL(endsOn);
  stray.searchParams.set("state", "another-sign-in");
  expect((await browserReturns(stray.toString())).status).toBe(404);

  const back = await browserReturns(endsOn);
  expect(back.status).toBe(200);
  expect(back.page).toContain(m.settingsDevicesSignInsReturnPassed({ who: there.who }));
  const codexRow = group.locator('[data-account-row]:has-text("Codex")');
  await expect(codexRow).toContainText(`${100 - computer.used}%`);
  // Taken once: this Mac no longer listens there.
  await expect
    .poll(() =>
      browserReturns(endsOn).then(
        () => "listening",
        () => "closed",
      ),
    )
    .toBe("closed");
}
