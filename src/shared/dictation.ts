import { z } from "zod";
import type { KeySystem } from "./platform";

export const dictationKeySchema = z.enum(["AltRight", "MetaRight", "ControlRight"]);
export type DictationKey = z.infer<typeof dictationKeySchema>;
/**
 * The mouse buttons that may dictate, counted from the left button as 1: those
 * past the fifth, which mean nothing to a page or the system, and which a Mac
 * reads from the app's own events (docs/composer.md, "Voice").
 */
export const FIRST_DICTATION_MOUSE_BUTTON = 6;
export const dictationMouseButtonSchema = z
  .number()
  .int()
  .min(FIRST_DICTATION_MOUSE_BUTTON)
  .max(32);
/** A mouse button past the fifth went down or up in the focused window (`inf:keyboard:mouse-button`). */
export const mouseButtonPressSchema = z.object({
  button: z.number().int().min(1).max(32),
  down: z.boolean(),
});
export type MouseButtonPress = z.infer<typeof mouseButtonPressSchema>;
/**
 * A saved mouse button dictates in place of the key. The key stays saved
 * beside it, so a version that reads no mouse button keeps a key to dictate.
 */
export const dictationSettingsSchema = z.object({
  enabled: z.boolean(),
  key: dictationKeySchema,
  mouseButton: dictationMouseButtonSchema.optional(),
});
export type DictationSettings = z.infer<typeof dictationSettingsSchema>;
export const DEFAULT_DICTATION: DictationSettings = { enabled: true, key: "AltRight" };

/** The key that dictates, or null while a mouse button does. */
export function dictationKeyCode(settings: DictationSettings): DictationKey | null {
  return settings.mouseButton === undefined ? settings.key : null;
}

export function dictationKeyCap(key: DictationKey, words: KeySystem = "mac"): string {
  return words === "mac"
    ? { AltRight: "⌥", MetaRight: "⌘", ControlRight: "⌃" }[key]
    : { AltRight: "Alt", MetaRight: "Super", ControlRight: "Ctrl" }[key];
}

/**
 * Whether the key also holds shortcuts: right ⌘ and right ⌃ (right Super and
 * right Ctrl on Linux) do, so a press of one records only once it is clearly
 * not one (docs/composer.md, "Voice"). Right ⌥ types characters instead, and
 * records the moment it goes down.
 */
export function dictationKeyHoldsShortcuts(key: DictationKey): boolean {
  return key !== "AltRight";
}
