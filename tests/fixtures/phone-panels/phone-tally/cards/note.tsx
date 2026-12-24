import type { PanelProps, StoreValue } from "@infinitary/contracts";
import { Button, Input } from "@infinitary/ui";
import { useEffect, useState } from "react";
import { useSoundRule } from "../sound";

/**
 * The phone panel fixture's card (INF-3830 piece 3): put up on Home by the panel's title-row button or its own press,
 * it says who put it up and how many times, and opens the test home's seeded task's record from the captain's tap.
 * It also shows its panel's store's `noted`, read again as each change of the store lands, so the journey sees a
 * write on the computer reach the card while it shows, and holds a text box the journey types in with the keyboard up.
 * It lists the keys its page hears outside that box, so the journey sees a hardware key reach the card after a tap on it;
 * until one comes there is no line, which would push the box out of the card on an iPhone on its side.
 * It says whether its page may start sound before a tap (`useSoundRule`), which a panel's card never may.
 */
export default function Note({ card, point, store }: PanelProps) {
  const from = (card?.data as { from?: string } | null)?.from ?? "nobody";
  const [noted, setNoted] = useState<StoreValue | undefined>(undefined);
  const [reply, setReply] = useState("");
  const sound = useSoundRule();
  const [heard, setHeard] = useState("");
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.target instanceof HTMLInputElement)) setHeard((keys) => `${keys} ${event.key}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    let live = true;
    const read = () => void store.get("noted").then((value) => live && setNoted(value));
    read();
    const off = store.subscribe(() => read());
    return () => {
      live = false;
      off();
    };
  }, [store]);
  return (
    <div style={{ display: "grid", gap: "var(--space-2)" }}>
      <p style={{ margin: 0 }}>{`Note from ${from}`}</p>
      <p style={{ margin: 0 }}>{`Put up ${card?.revision ?? 0} times`}</p>
      <p style={{ margin: 0 }}>{`Noted ${typeof noted === "number" ? noted : 0}`}</p>
      {heard ? <p style={{ margin: 0 }}>{`Heard${heard}`}</p> : null}
      <Input
        aria-label="A reply to the note"
        value={reply}
        onChange={(event) => setReply(event.currentTarget.value)}
      />
      <div style={{ display: "flex", gap: "var(--space-2)" }}>
        <Button onClick={() => void point.openRecord("phone-fixture")}>Open the record</Button>
      </div>
      {/* Last: on an iPhone on its side the box's middle only just fits the card with the page at its top (INF-6926). */}
      <p style={{ margin: 0 }}>{sound}</p>
    </div>
  );
}
