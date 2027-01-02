import { FRAME_BRIDGE_VERSION, type FrameAdvocate, type HostMessage } from "@shared/plugins/bridge";

/** The advocate's mark a card body's mount hands its document, and what it hears back (docs/card-authoring.md, "The advocate's mark"). */
export type FrameAdvocateSpec = {
  /** The mark for the card's exact version; absent, the body has none. */
  advocate?: FrameAdvocate;
  /** Whether one of the body's marks carries the card's percent, as the body says once it has drawn the mark it was handed. */
  onAdvocateDrawn?: (percent: boolean) => void;
};

const NO_ADVOCATE: FrameAdvocate = { on: false, mark: null };

/** Hands a document the mark; an absent one takes the marks away. */
export const advocateMessage = (advocate: FrameAdvocate | undefined): HostMessage => ({
  fm: FRAME_BRIDGE_VERSION,
  type: "advocate",
  ...(advocate ?? NO_ADVOCATE),
});
