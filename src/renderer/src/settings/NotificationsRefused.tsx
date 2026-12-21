import * as m from "@shared/i18n/messages.generated";
import { useEffect, useState } from "react";
import { Button, StatusDot } from "../design";

/**
 * Whether macOS refuses this computer's notifications, read again each time
 * the window comes back to the front, as from System Settings.
 */
export function useNotificationsRefused(): boolean {
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    let live = true;
    const read = () =>
      void window.infinitary.app
        .notificationsRefused()
        .then((answer) => live && setRefused(answer.refused))
        .catch(() => {});
    read();
    window.addEventListener("focus", read);
    return () => {
      live = false;
      window.removeEventListener("focus", read);
    };
  }, []);
  return refused;
}

/** What stands under the notification choice while macOS shows none of what it posts (docs/view.md, "Notifications"). */
export function NotificationsRefused() {
  const line = m.settingsGeneralNotifyRefused();
  return (
    <div
      data-notifications-refused=""
      style={{
        flexBasis: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "var(--space-4)",
        marginBlockStart: "var(--space-3)",
      }}
    >
      {/* The dot carries the warning color: --warn words on the light theme are under 4.5:1. */}
      <span style={{ fontSize: "var(--text-sm)", color: "var(--fg-1)" }}>
        <span aria-hidden="true">
          <StatusDot
            tone="warn"
            label={line}
            nativeTitle={false}
            style={{ marginInlineEnd: "var(--space-2)", verticalAlign: "middle" }}
          />
        </span>
        {line}
      </span>
      <Button
        variant="secondary"
        size="sm"
        style={{ flexShrink: 0 }}
        onClick={() => void window.infinitary.app.openNotificationSettings().catch(() => {})}
      >
        {m.shellVoiceOpenSettings()}
      </Button>
    </div>
  );
}
