import type { Card } from "@shared/cards";
import type { SecretAction } from "@shared/secrets";
import { expect, it } from "vitest";
import type { CoreDispatch } from "../dispatcher";
import { fixture } from "../secrets/settingsTestKit";
import { SettingPressCards } from "./settingPressCards";

/**
 * The captain's ask that the first mate and the crew can remove a saved secret for them, and its
 * settled plan: the captain's press forgets the one secret its card
 * names, a replaced one stays, and no value reaches the card or the first mate. Secrets and its
 * storage are the real ones; its custody and the dispatcher's queue are stand-ins.
 */

const KEPT = "backblaze-key";
const OLD = "fastmail-app";

async function home() {
  const f = fixture();
  await f.put(KEPT);
  await f.put(OLD);
  const cards = new Map<string, Pick<Card, "id" | "title" | "body" | "actions">>();
  const told: { outcome: string; title: string; reason?: string }[] = [];
  let beforeStep = async () => {};
  const start = () => {
    const press = new SettingPressCards({
      facts: {
        devices: () => [],
        homeName: () => "Mac mini",
        abilitiesUnreadable: () => false,
        keepsCopy: () => false,
        scheduler: { isOn: () => true, canTurn: () => true, waiting: () => 0 },
        keptJobs: () => [],
      },
      raise: (card) => void cards.set(card.id, card),
    });
    press.attachFirstmate((facts) => told.push(facts));
    press.bindDispatch(
      (async (_: string, [action]: [SecretAction], actor: { stillStands: () => void }) => {
        await beforeStep();
        actor.stillStands();
        return f.settings.action(action);
      }) as unknown as CoreDispatch,
      () => true,
    );
    press.attachSecrets((ref) => f.settings.toForget(ref));
    return press;
  };
  let press = start();
  return {
    f,
    cards,
    told,
    propose: (ref: string) => press.propose("secret-forget", { ref }),
    /** The captain's press on the button the card shows now. */
    async click(cardId: string) {
      const effect = cards.get(cardId)?.actions.find((action) => action.default)?.effect;
      if (effect?.kind !== "host") throw new Error("The card has no button to press.");
      press.check(effect.arg, cardId);
      await press.start(effect.arg);
    },
    restart: async () => {
      await f.restart();
      press = start();
    },
    replace: async (ref: string) => {
      const entry = (await f.entries()).find((one) => one.ref === ref);
      await f.settings.put({
        ref,
        label: ref,
        value: `invented-new-${ref}`,
        expectedVersion: entry?.version ?? 0,
        expectedRevision: entry?.revision ?? null,
        environment: "",
      });
    },
    inLineFirst: (change: () => Promise<void>) => {
      beforeStep = change;
    },
    kept: async () => (await f.entries()).map((entry) => entry.ref).sort(),
  };
}

it("forgets only the secret its card names, on the press alone, and shows no value", async () => {
  const at = await home();
  const answer = await at.propose(OLD);
  expect(await at.kept()).toEqual([KEPT, OLD]);
  const card = at.cards.get(answer.cardId);
  expect(card?.title).toBe("Forget the fastmail-app secret?");
  expect(card?.body).toContain("Mac mini");

  await at.click(answer.cardId);
  expect(await at.kept()).toEqual([KEPT]);
  expect(at.told.map((each) => each.outcome)).toEqual(["applied"]);
  expect(at.f.confirms()).toBe(0);
  expect(JSON.stringify([answer, [...at.cards.values()], at.told])).not.toContain("invented-");
});

it("keeps a secret replaced since its card went up, and asks about the new one", async () => {
  const at = await home();
  const { cardId } = await at.propose(OLD);
  await at.replace(OLD);
  await at.click(cardId);
  expect(await at.kept()).toEqual([KEPT, OLD]);
  expect(at.told.map((each) => each.outcome)).toEqual(["failed"]);

  await at.click(cardId);
  expect(await at.kept()).toEqual([KEPT]);
});

it("keeps a secret replaced while the press waits in line", async () => {
  const at = await home();
  const { cardId } = await at.propose(OLD);
  at.inLineFirst(() => at.replace(OLD));
  await at.click(cardId);
  expect(await at.kept()).toEqual([KEPT, OLD]);
  expect(at.told.map((each) => each.outcome)).toEqual(["failed"]);
});

it("forgets on a press made after the app started again", async () => {
  const at = await home();
  const { cardId } = await at.propose(OLD);
  await at.restart();
  await at.click(cardId);
  expect(await at.kept()).toEqual([KEPT]);
});

it("counts a secret already forgotten in Settings as done", async () => {
  const at = await home();
  const { cardId } = await at.propose(OLD);
  await at.f.owner().forgetSecret(OLD);
  await at.click(cardId);
  expect(at.told.map((each) => each.outcome)).toEqual(["applied"]);
});

it("puts up no card for a sign-in the app keeps, an unknown secret or locked Secrets", async () => {
  const at = await home();
  const signIn = await at.f.settings.keepHidden({
    label: "Google sign-in",
    value: Buffer.from("1//invented-google-refresh"),
  });
  await expect(at.propose(signIn ?? "")).rejects.toThrow("Google sign-in");
  await expect(at.propose("no-such-key")).rejects.toThrow("no longer in Secrets");
  at.f.custody.state = "locked";
  await expect(at.propose(OLD)).rejects.toThrow("not open on Mac mini");
  expect(at.cards.size).toBe(0);
});
