import type { PanelProps } from "@infinitary/contracts";
import KnowledgeBrowser from "../browser";
import styles from "../browser.css";
import { knowledgeAsk } from "../place";

/**
 * The browser as a card view, the phone's Knowledge page in its Settings card (docs/ios.md, "Knowledge in Settings"): the phone
 * cannot read an item itself, so it hands over `{ item }` and the card reads it as the Mac's Settings does. Nothing on
 * the desktop puts this card up, so it draws the phone's tighter rows.
 */
export default function KnowledgeBrowserCard({ card, reads, point, view }: PanelProps) {
  const item = (card?.data as { item?: unknown } | null)?.item;
  const data = typeof item === "string" ? knowledgeAsk(item) : null;
  return (
    <>
      <style>{styles}</style>
      {card ? (
        <KnowledgeBrowser card={{ ...card, data }} reads={reads} point={point} view={view} phone />
      ) : null}
    </>
  );
}
