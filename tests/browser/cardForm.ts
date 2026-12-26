import { FRAME_BRIDGE_VERSION, type FrameAnswer } from "@shared/plugins/bridge";
import { frameCsp } from "@shared/plugins/containment";
import { buildFrameDocument } from "@shared/plugins/frameDocument";
import { expect } from "vitest";
import { commands } from "vitest/browser";
import { cardStylesheet } from "../../src/renderer/src/cards/prototypeSrcdoc";

/**
 * A card body's questions alone in their frame: the real bridge, frame
 * document and card stylesheet, sandboxed as a card's mount draws them, with
 * the mount's own side of the conversation played here.
 */

export type CardFormReading = { type: string; document?: string; answers?: FrameAnswer[] };

/** Draws `html` in a frame named `name` with its form on, and answers every reading the bridge posts. */
export async function mountCardForm(name: string, html: string): Promise<CardFormReading[]> {
  const frame = document.createElement("iframe");
  frame.name = name;
  frame.title = name;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.style.cssText = "width:600px;height:460px;border:0";
  const heard: CardFormReading[] = [];
  addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data as CardFormReading;
    heard.push(data);
    if (data.type !== "ready") return;
    for (const message of [
      { type: "keys", pictures: true, escape: false },
      { type: "initialize", document: data.document },
      { type: "form", fill: [], readOnly: false },
    ])
      frame.contentWindow?.postMessage({ fm: FRAME_BRIDGE_VERSION, ...message }, "*");
  });
  frame.srcdoc = buildFrameDocument({
    csp: frameCsp([]),
    theme: "dark",
    style: cardStylesheet(),
    html,
  });
  document.body.replaceChildren(frame);
  await expect.poll(() => heard.some((message) => message.type === "answers")).toBe(true);
  return heard;
}

/** The newest reading's answer to the question `name`: what the window keeps in the card's draft. */
export function answerTo(heard: CardFormReading[], name: string): FrameAnswer | undefined {
  const last = heard.filter((message) => message.type === "answers").at(-1);
  return last?.answers?.find((answer) => answer.name === name);
}

/**
 * The Something else field of the question `name`: whether it shows, and its
 * words. Found by the bridge's own mark within the question's fieldset, never
 * by its place beside the row, where the bridge puts the field's count too.
 */
export const writeInField = (frame: string, name: string) =>
  commands.evaluateInFrame(
    frame,
    ((question: string) => {
      const field = document
        .querySelector(`input[name="${question}"][data-inf-write-in]`)
        ?.closest("fieldset")
        ?.querySelector<HTMLTextAreaElement>("textarea[data-inf-write-in-field]");
      return { shown: field?.checkVisibility() ?? false, words: field?.value ?? null };
    }).toString(),
    name,
  ) as Promise<{ shown: boolean; words: string | null }>;
