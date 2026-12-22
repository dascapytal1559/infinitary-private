import * as m from "@shared/i18n/messages.generated";
import { useEffect, useState } from "react";
import { Button, StatusDot } from "../design";
import { thisDesktop } from "../design/core/desktop";

/**
 * Whether macOS or Windows refuses this computer's notifications, null when
 * it could not be read, read again each time the window comes back to the
 * front, as from System Settings.
 */
export function useNotificationsRefused(): boolean | null {
  const [refused, setRefused] = useState<boolean | null>(false);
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

/**
 * What stands under the notification choice while macOS or Windows shows
 * none of what it posts, or could not be read (docs/view.md, "Notifications").
 */
export function NotificationsRefused({ unread }: { unread: boolean }) {
  const { windows } = thisDesktop();
  const line = windows
    ? unread
      ? m.settingsGeneralNotifyUnreadWindows()
      : m.settingsGeneralNotifyRefusedWindows()
    : unread
      ? m.settingsGeneralNotifyUnread()
      : m.settingsGeneralNotifyRefused();
  return (
    <div
      data-notifications-refused={unread ? "unread" : "refused"}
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
            tone={unread ? "idle" : "warn"}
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
        {windows ? m.shellVoiceOpenWindowsSettings() : m.shellVoiceOpenSettings()}
      </Button>
    </div>
  );
}
