import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { PanelCardChrome } from "../cards/PanelCardView";
import { CARD_MAX_HEIGHT, ResponseCard } from "../design/cards/ResponseCard";
import { SettingsScreen } from "./SettingsScreen";

/**
 * Settings as one card on the stage (docs/renderer.md, "Settings on the
 * stage"): a Full-width stack entry at the stage's height, over the message
 * box, which stays usable under it. The panel card's row of chrome - the
 * title and the corner's maximize and Hide - and under it the same Settings
 * screen: its Find field, its tab column and the shown section, scrolling
 * inside the card.
 */
export function SettingsCard({ onDrawn }: { onDrawn: () => void }) {
  // Settings draws in the window's own document, so it is drawn once mounted.
  useEffect(() => {
    onDrawn();
  }, [onDrawn]);
  const title = m.shellTopBarSettings();
  return (
    <ResponseCard
      width="100%"
      minHeight={0}
      title={title}
      style={{ height: CARD_MAX_HEIGHT }}
      bodyStyle={{ marginTop: 0, padding: 0, overflow: "hidden", scrollbarGutter: "auto" }}
      chrome={<PanelCardChrome title={title} attribution={null} />}
    >
      <div data-settings-card="" style={{ position: "relative", height: "100%" }}>
        <SettingsScreen />
      </div>
    </ResponseCard>
  );
}
