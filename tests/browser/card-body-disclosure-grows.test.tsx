import { useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { useCardPresentation } from "../../src/renderer/src/cards/cardPresentation";
import "../../src/renderer/src/design/styles.css";

/**
 * Pressing a line on the Landed card opens that change's story in place
 * (INF-671, the design the captain picked). The card had been revised in
 * place, so its body's contents were a newer element than the one the
 * card's height watched: the story grew the body frame to 791 px while the
 * card stayed 464 px tall, a 234 px window onto the story, under a 634 px
 * envelope. These are those readings, from the desktop window at
 * 1280 x 1000.
 */
const ENVELOPE = 634;
const SHELL = 464;
const FOOTER = 53;
const OPENED = 791;

function Card({ drawn, body }: { drawn: number; body: number }) {
  const shell = useRef<HTMLDivElement>(null);
  useCardPresentation(shell, "card-landed", "body-1", "safe", true);
  return (
    <div
      data-card-envelope=""
      style={{ height: ENVELOPE, display: "flex", alignItems: "center", justifyContent: "center" }}
    >
      <div ref={shell} data-card-presentation="" style={{ width: 400 }}>
        <div data-stage-entry="shown" style={{ position: "relative" }}>
          <section data-response-card="" style={{ display: "flex", flexDirection: "column" }}>
            <div
              data-card-middle=""
              style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}
            >
              <div data-card-body="" style={{ overflowY: "auto", flex: 1, minHeight: 0 }}>
                {/* A new element for each drawing, as a body revised in place mounts one. */}
                <div key={drawn} data-drawing={drawn} style={{ height: body }} />
              </div>
            </div>
            <div data-card-actions="" style={{ height: FOOTER }} />
          </section>
        </div>
      </div>
    </div>
  );
}

/** Three of the page's rendering updates, each of which delivers the size reports due. */
const settled = async () => {
  for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done));
};

test("a card revised in place grows when a disclosure in its body opens", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const draw = (drawn: number, body: number) =>
    flushSync(() => root.render(<Card drawn={drawn} body={body} />));
  const height = () =>
    host.querySelector("[data-card-presentation]")?.getBoundingClientRect().height;

  draw(1, SHELL - FOOTER);
  await expect.poll(height).toBe(SHELL);
  // The revision: the same card and height, a new body element, settled
  // before the disclosure opens, as the captain reads it before pressing.
  draw(2, SHELL - FOOTER);
  await settled();
  // The disclosure opens: only the new element's height changes, no node is added.
  draw(2, OPENED);
  await expect.poll(height).toBe(ENVELOPE);

  root.unmount();
  host.remove();
});
