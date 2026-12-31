import { CREWMATE_TAB_VIA } from "@shared/provenance";
import { Type } from "typebox";
import { appTool } from "../axi/appToolWords";
import { bindTool, callWithSignal, crewmateTool } from "../session/tools";

export const CLOSE_CARD_TOOL_NAME = "close_card";

export function closeCardToolDescription(): string {
  return [
    `Withdraw a card of YOUR OWN that is no longer valid or necessary, by the id ${appTool("emit_card")} returned.`,
    "Never withdraw a note emitted as this turn's answer.",
    "Close a decision only when the choice no longer applies, as obsolete, never to answer for the captain.",
    // i18n-exempt: served only to a model, never shown
    "To ask again, revise it under its id: only a revision keeps what was entered.",
    // i18n-exempt: tool text served only to a model
    `When the captain explicitly asks to remove a card, close it even if ended, naming their reply with answers_message or their message with ask_id (${CREWMATE_TAB_VIA} for your Crewmate tab); if the reply also settles it, settle first.`,
    // i18n-exempt: tool text served only to a model
    "For a fold, first revise the receiving card and pass folded_into too on each close.",
    // i18n-exempt: tool text served only to a model
    "The first mate can dismiss any ended card but passes requests for a crewmate's open card to its author.",
  ].join(" ");
}

export type CloseCardInput = {
  cardId: string;
  reason?: string;
  /** The captain asked for this card to go: the message asking, and for a fold the card now holding its content. */
  foldedInto?: string;
  answersMessage?: number;
  askId?: string;
};

export type OnCardClosed = (input: CloseCardInput) => string;

/** close_card, shared by the Firstmate and every crewmate on both runtimes. */
export const CLOSE_CARD_TOOL = crewmateTool({
  name: CLOSE_CARD_TOOL_NAME,
  label: "Close card",
  description: closeCardToolDescription(),
  parameters: Type.Object({
    card_id: Type.String(),
    reason: Type.Optional(
      Type.String({
        description:
          "Why you ended it, in one plain line; a seen card stays up, marked ended, with it unless removed by request",
      }),
    ),
    folded_into: Type.Optional(
      Type.String({
        // i18n-exempt: tool text served only to a model
        description:
          "For a fold, with answers_message or ask_id: the open card that now holds this one's content",
      }),
    ),
    answers_message: Type.Optional(
      Type.Integer({
        minimum: 1,
        // i18n-exempt: tool text served only to a model
        description:
          "The number of the captain's reply asking for this card to go, on this ended card, a card of yours or folded_into. Not with ask_id. It answers nothing",
      }),
    ),
    ask_id: Type.Optional(
      Type.String({
        // i18n-exempt: tool text served only to a model
        description: `The id of their main-box message asking for this card to go, or ${CREWMATE_TAB_VIA} for their latest line in your Crewmate tab. Not with answers_message. It answers nothing`,
      }),
    ),
  }),
  bind: ({ onCloseCard }) =>
    onCloseCard &&
    (async (params, signal) => ({
      text: await callWithSignal(
        onCloseCard,
        [
          {
            cardId: params.card_id,
            ...(params.reason !== undefined ? { reason: params.reason } : {}),
            ...(params.folded_into !== undefined ? { foldedInto: params.folded_into } : {}),
            ...(params.answers_message !== undefined
              ? { answersMessage: params.answers_message }
              : {}),
            ...(params.ask_id !== undefined ? { askId: params.ask_id } : {}),
          },
        ],
        signal,
      ),
    })),
});

export function createCloseCardTool(onClose: OnCardClosed) {
  return bindTool(CLOSE_CARD_TOOL, { onCloseCard: onClose });
}
