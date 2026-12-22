import { z } from "zod";
import type { ActionLine } from "./actions";
import * as m from "./i18n/messages.generated";
import { choosableLanguages } from "./i18n/start";
import type { KeyReminders } from "./keyReminders";
import {
  type Appearance,
  CREW_MOTION_PARTS,
  type CrewLabels,
  crewGroupingSchema,
  crewLabelsOf,
  crewLabelsSchema,
  crewMotionSchema,
  crewSpotlightSchema,
  DEFAULT_CREW_LABELS,
  defaultCardSizeSchema,
  panelSpacingSchema,
  projectLabelsSchema,
  settingsPlaceSchema,
  uiSizeSchema,
  washStrengthSchema,
} from "./preferences";
import {
  crewGroupingValue,
  crewLabelsValue,
  crewModelNamesValue,
  crewMotionValue,
  crewSpotlightValue,
  dependencyArrowsValue,
  leftSideValue,
  panelSpacingValue,
  projectLabelsValue,
  queuedRowsValue,
  rightSideValue,
  settingsPlaceValue,
  sideBySideValue,
  sizeValue,
  washValue,
} from "./settingValues";
import { DEFAULT_USAGE_UNIT, usageUnitSchema } from "./usage";

/** What a crew labels change's Activity line says each choice shows. */
// i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
const CREW_LABEL_DONE: Record<CrewLabels, string> = {
  model: "show model names",
  key: "show task keys",
  short: "show short titles",
  off: "off",
};

/** A crew motion change: any of this build's parts, never an earlier build's speed or tilt. */
const crewMotionChangeSchema = crewMotionSchema
  .pick({
    firstMateSpeed: true,
    firstMateRingSize: true,
    projectRingSpeed: true,
    projectRingStretch: true,
    groupRingSpeed: true,
    groupRingSize: true,
  })
  .extend({ size: crewMotionSchema.shape.size.optional() });

/**
 * Settings → Appearance's lines past the theme and fonts, and Usage's unit:
 * each changes its own fields of the one appearance request
 * (primitives/app-actions.md).
 */
export const appearanceLines = {
  "window-wash": {
    fields: ["washStrength"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ strength: washStrengthSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Window wash opacity, 0–100 percent, when asked.",
    toRequest: (v, current) => [{ ...(current as Appearance), washStrength: v.strength }],
    readValue: washValue,
    done: (v) => `window wash ${v.strength}%`,
    settled: (from, to) => `window wash ${from.strength}% → ${to.strength}%`,
  },
  "window-size": {
    fields: ["size"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ size: uiSizeSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Whole-window size, 80, 90, 100, 110, 125 or 150 percent, when asked: larger makes text and everything around it bigger, and smaller fits more on a small screen. The size keys and the View menu step through the same sizes.",
    toRequest: (v, current) => [{ ...(current as Appearance), size: v.size }],
    readValue: sizeValue,
    done: (v) => `window size ${v.size}%`,
    settled: (from, to) => `window size ${from.size}% → ${to.size}%`,
  },
  "crew-labels": {
    fields: ["crewLabels", "showCrewModelNames"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ label: crewLabelsSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "What each crewmate's label in the crew animation shows, when asked: short (the default) its task's short title, model names its model, key its task's key, and off shows none. Labels show only while one orbit holds the crew, 12 or fewer.",
    toRequest: (v, current) => [
      {
        ...(current as Appearance),
        crewLabels: v.label,
        showCrewModelNames: v.label !== "off",
      },
    ],
    readValue: crewLabelsValue,
    done: (v) => `crew labels ${CREW_LABEL_DONE[v.label as CrewLabels]}`,
  },
  // A panel's older switch (src/shared/panelSettings.ts): visible false is
  // Off, and visible true shows the default only when the labels were off,
  // so it never undoes a model or key someone chose.
  "crew-model-names": {
    fields: ["crewLabels", "showCrewModelNames"],
    saidBy: "crew-labels",
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ visible: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Show or hide the crew labels, kept for panels; use crew-labels to choose what they show.",
    toRequest: (v, current) => {
      const was = crewLabelsOf(current as Appearance);
      const label: CrewLabels = !v.visible ? "off" : was === "off" ? DEFAULT_CREW_LABELS : was;
      return [{ ...(current as Appearance), crewLabels: label, showCrewModelNames: v.visible }];
    },
    readValue: crewModelNamesValue,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) => `crew labels ${v.visible ? "shown" : "hidden"}`,
  },
  "side-by-side-views": {
    fields: ["sideBySideViews"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Show views side by side on wide windows, when asked: on (the default) shows the card list, the card and the conversation as columns once the window is wide enough; off keeps one view at a time. It changes only how this window lays them out, never any card.",
    toRequest: (v, current) => [{ ...(current as Appearance), sideBySideViews: v.on }],
    readValue: sideBySideValue,
    done: (v) => `side-by-side views ${v.on ? "on" : "off"}`,
  },
  "settings-place": {
    fields: ["settingsPlace"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ place: settingsPlaceSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Where Settings opens on this computer's desktop window, when asked: card (the default) opens Settings as one maximized card on the stage, above the message box, which stays in reach; window opens it over the whole window, with Back to leave. Settings already open moves to the new place at once. It changes no setting inside Settings, and phones keep their own Settings.",
    toRequest: (v, current) => [{ ...(current as Appearance), settingsPlace: v.place }],
    readValue: settingsPlaceValue,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) => `Settings opens ${v.place === "window" ? "in the whole window" : "as a card"}`,
  },
  "panel-spacing": {
    fields: ["panelSpacing"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ spacing: panelSpacingSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "The space between one side panel and the next on both sides of the window, 0–32 pixels, when asked: 12 is the default, smaller fits more panels in a side, and larger spaces them out. It changes no panel's own size or contents, and the Size setting scales it with everything else.",
    toRequest: (v, current) => [{ ...(current as Appearance), panelSpacing: v.spacing }],
    readValue: panelSpacingValue,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) => `panel spacing ${v.spacing} px`,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    settled: (from, to) => `panel spacing ${from.spacing} px → ${to.spacing} px`,
  },
  "left-side": {
    fields: ["leftSide"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Show or hide the whole left side of the window, when asked: off hides every panel on the left, keeping each one's place and state, while cards and the message box keep their widths, centred in the room the other side leaves; on (the default) brings them back. A panel's own show or hide is separate.",
    toRequest: (v, current) => [{ ...(current as Appearance), leftSide: v.on }],
    readValue: leftSideValue,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) => `left side ${v.on ? "on" : "off"}`,
  },
  "right-side": {
    fields: ["rightSide"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Show or hide the whole right side of the window, when asked: off hides every panel on the right, keeping each one's place and state, while cards and the message box keep their widths, centred in the room the other side leaves; on (the default) brings them back. A panel's own show or hide is separate.",
    toRequest: (v, current) => [{ ...(current as Appearance), rightSide: v.on }],
    readValue: rightSideValue,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) => `right side ${v.on ? "on" : "off"}`,
  },
  "dependency-arrows": {
    fields: ["dependencyArrows"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ side: z.enum(["off", "left", "right"]) }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Where the Tasks panel draws its blocked-by arrows, when asked: right (the default) or left of the rows, or off.",
    toRequest: (v, current) => [{ ...(current as Appearance), dependencyArrows: v.side }],
    readValue: dependencyArrowsValue,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) => `dependency arrows ${v.side}`,
  },
  "queued-rows": {
    fields: ["queuedRows"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ lines: z.enum(["one", "two"]) }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "How many lines a queued task's row takes in the Tasks panel, when asked: one (the default), or two, which adds what the task is waiting for under its title.",
    toRequest: (v, current) => [{ ...(current as Appearance), queuedRows: v.lines }],
    readValue: queuedRowsValue,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) => `queued rows on ${v.lines === "one" ? "one line" : "two lines"}`,
  },
  "crew-grouping": {
    fields: ["crewGrouping"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    // An older phone's switch saves through this action's own write.
    channels: ["inf:settings:crew-grouping:set"],
    value: z.strictObject({ grouping: crewGroupingSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "How the crew animation groups the crew, when asked: computer (the default) seats each computer's crew together; project seats each project's crew together, whichever computer runs them; none seats every crewmate on the first mate's ring. It changes only where crew sit in this computer's animation, never the choice another computer or a phone keeps for itself, tasks, focus or where work runs.",
    toRequest: (v, current) => [{ ...(current as Appearance), crewGrouping: v.grouping }],
    readValue: crewGroupingValue,
    done: (v) =>
      v.grouping === "project"
        ? m.settingsAppearanceCrewGroupedByProject()
        : v.grouping === "none"
          ? m.settingsAppearanceCrewNotGrouped()
          : m.settingsAppearanceCrewGroupedByComputer(),
  },
  "project-labels": {
    fields: ["projectLabels"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ labels: projectLabelsSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "What names each project group in the crew animation, when asked: icons (the default) shows the project's icon or initial, names shows its name in the icon's place. Only while the crew is grouped by project; it changes no project, task or grouping.",
    toRequest: (v, current) => [{ ...(current as Appearance), projectLabels: v.labels }],
    readValue: projectLabelsValue,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) => `project labels show ${v.labels}`,
  },
  "crew-motion": {
    fields: ["crewMotion"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    // Any part: a slider's change names only its own.
    value: crewMotionChangeSchema.refine((v) => Object.keys(v).length > 0, {
      // i18n-exempt: served to the first mate, a model, never shown
      message:
        "Name at least one of size, firstMateSpeed, firstMateRingSize, projectRingSpeed, projectRingStretch, groupRingSpeed and groupRingSize.",
    }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "How the crew orbits on this computer's home page, when asked, each a percent where 100 (the default) is the app's own look. size 50 to 200 scales the whole scene, first mate included. Each orbit has its own speed, 0 to 100, where 0 holds it still while crew still arrive and leave and nothing turns faster than 100: firstMateSpeed for the first mate's ring, projectRingSpeed for the organizations' rings on the ring the project groups sit on while grouped by project, which itself rests, groupRingSpeed for the crew orbits of every project or computer group. firstMateRingSize and groupRingSize, 50 to 150, spread those orbits' crew out or pull them in. projectRingStretch, 0 to 100, takes the project groups' ring from round (0) to filling the window (100). Name any of them; the others keep their values. Phones keep their own look.",
    toRequest: (v, current) => [
      { ...(current as Appearance), crewMotion: { ...crewMotionValue(current), ...v } },
    ],
    readValue: crewMotionValue,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) =>
      `crew motion ${CREW_MOTION_PARTS.filter((k) => v[k] !== undefined)
        .map((k) => `${k} ${v[k]}%`)
        .join(", ")}`,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    settled: (from, to) =>
      `crew motion ${CREW_MOTION_PARTS.filter((k) => from[k] !== to[k])
        .map((k) => `${k} ${from[k]}% → ${to[k]}%`)
        .join(", ")}`,
  },
  "crew-spotlight": {
    fields: ["crewSpotlight"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ spotlight: crewSpotlightSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Which crew the crew animation keeps in full light, when asked: everyone (the default); working, the crew at work; or needs-you, the crew the Tasks panel lists under Waiting on you. The rest drop to a quarter of their light, as for another project's focus; nothing moves or hides. It applies on this computer's home page and on every phone.",
    toRequest: (v, current) => [{ ...(current as Appearance), crewSpotlight: v.spotlight }],
    readValue: crewSpotlightValue,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) =>
      v.spotlight === "working"
        ? "crew spotlight on the working crew"
        : v.spotlight === "needs-you"
          ? "crew spotlight on the crew waiting on you"
          : "crew spotlight on everyone",
  },
  "ambient-away": {
    fields: ["ambientPlaysWhenAway"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ pause: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Pause when you're away, when asked: with pause true the ambient music pauses while nobody is at the computer and plays again once someone is back (the default); pause false keeps it playing. Only a Mac or a Windows PC notices nobody is there: on Linux the music never pauses for this, whatever the switch says, so never tell a Linux user it does.",
    toRequest: (v, current) => [{ ...(current as Appearance), ambientPlaysWhenAway: !v.pause }],
    readValue: (current) => ({ pause: (current as Appearance).ambientPlaysWhenAway !== true }),
    done: (v) => `ambient music ${v.pause ? "pauses" : "plays"} while you're away`,
  },
  "card-size": {
    // Keep cards maximized turned on or off forgets the last maximize (cardsMaximized).
    fields: ["defaultCardSize", "keepCardsMaximized", "cardsMaximized"],
    sets: (v) => [
      ...(v.size === undefined ? [] : ["defaultCardSize"]),
      ...(v.keepMaximized === undefined ? [] : ["keepCardsMaximized", "cardsMaximized"]),
    ],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z
      .strictObject({
        size: defaultCardSizeSchema.optional(),
        keepMaximized: z.boolean().optional(),
      })
      .refine((v) => v.size !== undefined || v.keepMaximized !== undefined, {
        // i18n-exempt: served to the first mate, a model, never shown
        message: "Name size, keepMaximized or both.",
      }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "The size a card opens at (usual, wide, full or maximized) and Keep cards maximized, when asked: with it on, every card shows maximized after one is maximized, until one is restored.",
    // As the Settings switch: turning Keep cards maximized on or off forgets the last maximize.
    toRequest: (v, current) => [
      {
        ...(current as Appearance),
        ...(v.size === undefined ? {} : { defaultCardSize: v.size }),
        ...(v.keepMaximized === undefined
          ? {}
          : { keepCardsMaximized: v.keepMaximized, cardsMaximized: false }),
      },
    ],
    readValue: (current) => ({
      size: (current as Appearance).defaultCardSize ?? "usual",
      keepMaximized: (current as Appearance).keepCardsMaximized ?? false,
    }),
    done: (v) => `cards open ${v.size}, keep maximized ${v.keepMaximized ? "on" : "off"}`,
  },
  language: {
    fields: ["language"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({
      language: z
        .string()
        .refine((tag) => choosableLanguages().includes(tag), {
          // i18n-exempt: served to the first mate, a model, never shown
          message: `Choose one of ${choosableLanguages().join(", ")}, or null for the default.`,
        })
        .nullable(),
    }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: `The language the app speaks, when asked: one of ${choosableLanguages().join(", ")} by its tag, or null for the default.`,
    // No language is the default: the core removes the saved choice.
    toRequest: (v, current) => {
      const { language: _was, ...rest } = current as Appearance;
      return [v.language === null ? rest : { ...rest, language: v.language }];
    },
    readValue: (current) => ({ language: (current as Appearance).language ?? null }),
    done: (v) => `language ${v.language ?? "default"}`,
  },
  "usage-unit": {
    fields: ["usageUnit"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ unit: usageUnitSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Whether Settings → Usage shows amounts in tokens or estimated dollars (usd), when asked.",
    toRequest: (v, current) => [{ ...(current as Appearance), usageUnit: v.unit }],
    readValue: (current) => ({ unit: (current as Appearance).usageUnit ?? DEFAULT_USAGE_UNIT }),
    done: (v) => `usage shown in ${v.unit}`,
  },
  "key-reminders": {
    area: "appearance",
    tier: "asked",
    change: "inf:keyboard:reminders:set",
    current: "inf:keyboard:reminders",
    value: z.union([
      z.strictObject({ on: z.boolean() }),
      z.strictObject({ typingMark: z.boolean() }),
    ]),
    // i18n-exempt: served to the first mate, never shown as UI copy
    line: "Turn the key reminder on or off, as Settings → Keyboard's switch, when asked: after a click on a control that has a key, it names the key for a few seconds. Use typingMark instead of on to set Show key hint when input is out of focus. Each computer's window keeps its own; computer names which, this one's when omitted.",
    toRequest: (v) => [typeof v.typingMark === "boolean" ? { typingMark: v.typingMark } : v.on],
    readValue: (current) => ({
      on: (current as KeyReminders | null)?.on ?? null,
      typingMark: current == null ? null : ((current as KeyReminders).typingMark ?? false),
    }),
    trailOf: (args, result, before) => {
      const field = typeof args[0] === "boolean" ? "on" : "typingMark";
      const value = (result as KeyReminders)[field] ?? false;
      return ((before as KeyReminders | null)?.[field] ?? false) === value
        ? null
        : { [field]: value };
    },
    done: (v) =>
      typeof v.typingMark === "boolean"
        ? v.typingMark
          ? m.settingsKeyboardTypingMarkEnabled()
          : m.settingsKeyboardTypingMarkDisabled()
        : `key reminders ${v.on ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;
