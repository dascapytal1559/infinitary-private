import * as m from "./i18n/messages.generated.ts";
import { PLATFORM_ATTRIBUTE } from "./platform";

/**
 * The follow switch's title, naming the computer as its window knows it
 * (`data-platform`); code outside a window has none and says computer.
 */
export function followTitle(): string {
  const { document } = globalThis as {
    document?: { documentElement: { getAttribute(name: string): string | null } };
  };
  const platform = document?.documentElement.getAttribute(PLATFORM_ATTRIBUTE);
  if (platform === "darwin") return m.settingsAppearanceFollowMac();
  if (platform === "win32") return m.settingsAppearanceFollowPc();
  return m.settingsAppearanceFollowComputer();
}
