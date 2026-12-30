import { cardPlacesSchema } from "@shared/cardPlace";
import { type Card, cardSchema } from "@shared/cards";
import { PROTOCOL_VERSION } from "@shared/ipc";
import { expect, it } from "vitest";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { home } from "../../../tests/helpers/connectionHome";
import type { CoreDispatch } from "../dispatcher";

// The captain's plan for one level on every card: a desktop view older than levels reads a card
// strictly, so every answer that holds an open card leaves the level and the High mark off it, as
// a push does (`card-level.md`).
it("sends a card's level only to views that read it, in each answer that holds an open card", async () => {
  const card = cardSchema.parse({
    id: "card-t1-search",
    taskId: "t1",
    author: "crewmate",
    priority: 30,
    title: "Which search index should ship?",
    meta: "website",
    body: "<p>Both answer in 40 ms.</p>",
    actions: [{ id: "small", label: "Ship the small one", default: true }],
    status: "ready",
    createdAt: 1,
    highCard: true,
    level: "high",
  });
  const { highCard: _mark, level: _level, ...earlier } = card;
  const places = { places: [{ id: card.id, place: { place: "on_stack" } }], rows: [card] };
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      if (channel === "inf:cards:show") return card;
      if (channel === "inf:cards:places") return places;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["card-level"],
  });
  const answers = async (view: typeof old) => [
    ...(await view.invoke("inf:cards:list", [])),
    await view.invoke("inf:cards:show", [card.id]),
    ...(await view.invoke("inf:cards:places", [])).rows,
  ];
  // What a view of the version before this one parses each card with.
  const previous = cardSchema.omit({ highCard: true, level: true });
  expect((await answers(old)).map((sent) => previous.parse(sent))).toEqual([
    earlier,
    earlier,
    earlier,
  ]);
  expect(
    cardPlacesSchema
      .extend({ rows: previous.array() })
      .parse(await old.invoke("inf:cards:places", [])).places,
  ).toEqual(places.places);
  expect(await answers(current)).toEqual([card, card, card] satisfies Card[]);
  await old.close();
  await current.close();
});
