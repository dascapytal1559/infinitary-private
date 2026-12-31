import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ACTIONS, type ActionActor } from "@shared/actions";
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
      (async (
        _: string,
        [{ ref }]: [Extract<SecretAction, { kind: "forget" }>],
        { stillStands, forgets }: Extract<ActionActor, { kind: "captain" }>,
      ) => {
        await beforeStep();
        await stillStands?.();
        if (!forgets) throw new Error("The press named no secret of its own.");
        return f.settings.forgetShown(ref, forgets);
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
    /** Its record on disk stops being readable, as a failing disk leaves it. */
    damage: async (ref: string) => {
      const folder = join(f.dir, "values");
      for (const name of await readdir(folder)) {
        const path = join(folder, name);
        const text = await readFile(path, "utf8");
        if (!text.includes(`"${ref}"`)) continue;
        await writeFile(path, text.slice(0, text.length / 2));
        return path;
      }
      throw new Error(`No record of ${ref}.`);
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
  // The design rule for a card's footer: a destructive default is red.
  expect(card?.actions.find((action) => action.default)?.variant).toBe("danger");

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

// The review of the change: a record that cannot be read is left out of the list, and read as gone.
it("never counts a secret it cannot read as forgotten", async () => {
  const at = await home();
  const { cardId } = await at.propose(OLD);
  const record = await at.damage(OLD);
  await at.click(cardId);
  expect(at.told.map((each) => each.outcome)).toEqual(["failed"]);
  expect(at.cards.get(cardId)?.actions).toEqual([]);
  await expect(readFile(record)).resolves.toBeDefined();
  await expect(at.propose(OLD)).rejects.toThrow("could not read that secret on Mac mini");
});

// The review of the change: the names of entries hidden from agents reached the first mate.
it("lists none of the entries the app hides from agents, one left over included", async () => {
  const at = await home();
  at.f.settings.registerBroker({
    id: "web-search",
    keeps: { consumer: "web-search", named: () => [] },
    prepare: async () => undefined,
  });
  for (const hidden of [
    { label: "Google sign-in" },
    { label: "Brave Search key", consumer: "web-search" as const },
  ])
    await at.f.settings.keepHidden({ ...hidden, value: Buffer.from("invented-hidden") });
  const view = await at.f.settings.view();
  expect(view.entries.map((entry) => entry.unnamed === true)).toContain(true);
  expect(view.entries).toHaveLength(4);
  expect(ACTIONS["secret-forget"].readValue(view)).toEqual({
    secrets: [
      { ref: KEPT, name: KEPT },
      { ref: OLD, name: OLD },
    ],
  });
});

it("puts up no card for a sign-in the app keeps, an unknown secret or locked Secrets", async () => {
  const at = await home();
  const signIn = await at.f.settings.keepHidden({
    label: "Google sign-in",
    value: Buffer.from("1//invented-google-refresh"),
  });
  // Its name is hidden from agents, and the first mate reads what this refusal says.
  await expect(at.propose(signIn ?? "")).rejects.toThrow(
    "Infinitary keeps that secret for one of its own connections.",
  );
  await expect(at.propose("no-such-key")).rejects.toThrow("no longer in Secrets");
  at.f.custody.state = "locked";
  await expect(at.propose(OLD)).rejects.toThrow("not open on Mac mini");
  expect(at.cards.size).toBe(0);
});
