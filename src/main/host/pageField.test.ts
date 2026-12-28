import type { HostPageEvents } from "@core/host";
import { expect, it } from "vitest";
import {
  AskGrants,
  type ProtocolPage,
  protocolCommands,
  protocolMessage,
  protocolState,
} from "./pageProtocol";

/**
 * docs/task-browser.md, "Pictures for a small view": a page stopped on a
 * dialog answers no reading of its focused field, so a dialog ends the
 * reading and its picture goes without a field, while a page that is only
 * slow is waited for (INF-1258). The browser is a stand-in that, as Chrome
 * does, leaves every command to a stopped page unanswered until the dialog
 * closes.
 */

function paymentPage() {
  let stopped: (() => void)[] | undefined;
  let asked = 0;
  // The page's focus is on its body: no field has it.
  const answers: Record<string, unknown> = {
    "Runtime.evaluate": { result: { objectId: "document" } },
    "Runtime.callFunctionOn": { result: { objectId: "body", value: null } },
    "DOM.describeNode": { node: { backendNodeId: 7 } },
  };
  const shared: ProtocolPage = {
    sendTo: async <T>(method: string) => {
      asked += 1;
      const waiting = stopped;
      if (waiting) await new Promise<void>((resolve) => waiting.push(resolve));
      return (answers[method] ?? {}) as T;
    },
    // The person has not answered the dialog yet.
    events: new Proxy({} as HostPageEvents, { get: () => () => new Promise(() => undefined) }),
    onRefused: () => undefined,
    allow: () => false,
    grants: new AskGrants(),
    alive: () => true,
    url: () => "https://shop.example/pay",
    clipboard: { readText: () => "", keep: () => undefined, clear: () => {}, empty: () => true },
  };
  const state = protocolState(shared, { width: 1280, height: 800 });
  return {
    field: protocolCommands(shared, state).field,
    asked: () => asked,
    stop: () => {
      stopped = [];
    },
    dialogOpens: () =>
      protocolMessage(shared, state, "Page.javascriptDialogOpening", { type: "confirm" }),
    dialogCloses: () => {
      const waiting = stopped ?? [];
      stopped = undefined;
      for (const go of waiting) go();
      protocolMessage(shared, state, "Page.javascriptDialogClosed", {});
    },
  };
}

it("ends a reading as a dialog opens, asks a stopped page nothing, and reads again once it closes", async () => {
  const page = paymentPage();
  expect(await page.field()).toBeNull();

  page.stop();
  const beside = expect(page.field()).rejects.toThrow("stopped on a dialog");
  page.dialogOpens();
  await beside;

  const before = page.asked();
  await expect(page.field()).rejects.toThrow("stopped on a dialog");
  expect(page.asked()).toBe(before);

  page.dialogCloses();
  expect(await page.field()).toBeNull();
});
