import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { CardFiles } from "../../src/renderer/src/cards/CardFiles";
import { HtmlCardBody } from "../../src/renderer/src/cards/PrototypeBody";
import { ResponseCard } from "../../src/renderer/src/design/cards/ResponseCard";
import "../../src/renderer/src/design/styles.css";
import { fakeBridge } from "./bridge";
import { BODY, FILES, frames, TITLE } from "./cardBodyRoom";
import { freshHome } from "./freshHome";
import { speak, sweep } from "./languageSweep";

/**
 * A branch check's sweep of the card-body-room card found its three file rows
 * where the ledger names one folded row: on a busy runner the sweep read the
 * card before its body had reported the height that folds them. The card is
 * that test's, and its body's reports are held back as that runner did.
 */
test("the sweep reads a card only once its body has drawn and its files have folded", async () => {
  const bridge = fakeBridge(freshHome());
  bridge.answer("inf:cards:saved-files", { files: [], batch: null });
  Object.defineProperty(window, "infinitary", { value: bridge.api, configurable: true });
  speak("en-XA");

  const held: MessageEvent[] = [];
  const hold = (event: MessageEvent) => {
    if (event.source === window || event.data?.type !== "resize") return;
    event.stopImmediatePropagation();
    held.push(event);
  };
  window.addEventListener("message", hold, true);

  const host = document.createElement("div");
  host.style.setProperty("--card-max-height", "480px");
  document.body.append(host);
  const root = createRoot(host);
  const files = FILES.map((file, at) => ({
    ...file,
    id: `f${at}`,
    sha256: String(at).repeat(64),
    path: `/kept/${file.name}`,
  }));
  const fold = () =>
    host.querySelector("[data-card-files]")?.getAttribute("data-card-files") ?? "none";
  try {
    flushSync(() =>
      root.render(
        <ResponseCard
          title={TITLE}
          attachment={<CardFiles cardId="card-intake-round" files={files} folderName={TITLE} />}
        >
          <HtmlCardBody
            body={BODY}
            theme="dark"
            title={TITLE}
            declaredActionIds={[]}
            onAction={() => Promise.resolve()}
          />
        </ResponseCard>,
      ),
    );
    const foldWhenRead = sweep().read("home", host).then(fold);
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await frames(20);
    expect(fold()).toBe("whole");

    window.removeEventListener("message", hold, true);
    for (const { data, origin, source } of held)
      window.dispatchEvent(new MessageEvent("message", { data, origin, source }));
    expect(await foldWhenRead).toBe("named");
  } finally {
    window.removeEventListener("message", hold, true);
    root.unmount();
    host.remove();
  }
});
