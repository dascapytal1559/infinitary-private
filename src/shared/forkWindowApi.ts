// The fork's own members of the window's API, which `windowApi.ts` joins to its namespaces.
import type { BuildChangesAsk } from "./buildChanges";
import type { SystemModeRead } from "./channels/shell";
import type { ModelSlotsView, ReasoningChoice, Slot } from "./modelSlots";
import type { PhonePushKeySet, PhonePushKeyView } from "./phonePushKey";
import type { ProgramUpdateRequest, ProgramUpdatesView } from "./programUpdates";
import type { ProjectGroupAsk, ProjectGroupPreview } from "./projectGroups";

export type ForkVoiceApi = {
  callHold: (callId: string, on: boolean) => Promise<{ ok: true }>;
};

export type ForkAppApi = {
  /**
   * Listens on this computer's loopback addresses where a work computer's
   * sign-in sends the browser back, and passes the address it comes back
   * to on as that prompt's answer; false when it cannot listen there.
   */
  catchSignInReturn: (request: {
    signInId: string;
    promptId: string;
    link: string;
    who: string;
  }) => Promise<{ catching: boolean }>;
  /** Stops listening for that sign-in's return. */
  endSignInReturn: (signInId: string) => Promise<{ ok: true }>;
  /** Whether macOS or Windows refuses the notifications this computer posts; false where nothing says so, null when it could not be read. */
  notificationsRefused: () => Promise<{ refused: boolean | null }>;
  /** Opens this app's page in macOS's System Settings → Notifications, or Windows Settings → System → Notifications. */
  openNotificationSettings: () => Promise<{ ok: true }>;
  /** This computer's own Light or Dark, and each change of it. */
  systemMode: () => Promise<SystemModeRead>;
  onSystemMode: (listener: (read: SystemModeRead) => void) => () => void;
};

export type ForkDevicesApi = {
  /** A computer's picture by the hash its row carries, a base64 PNG; null when the home has none. */
  picture: (hash: string) => Promise<{ png: string } | null>;
  /** The Apple push key behind direct phone pushes; write-only, no answer carries it (docs/phone-push.md). */
  pushKey: () => Promise<PhonePushKeyView>;
  setPushKey: (key: PhonePushKeySet) => Promise<PhonePushKeyView>;
  removePushKey: () => Promise<PhonePushKeyView>;
};

export type ForkModelsApi = {
  setLevelReasoning: (slot: Slot, level: ReasoningChoice | null) => Promise<ModelSlotsView>;
  /** Whether each call's sound is kept (docs/live-voice/kept-sound.md). */
  liveVoiceSound: () => Promise<{ on: boolean }>;
  setLiveVoiceSound: (on: boolean) => Promise<{ on: boolean }>;
};

export type ForkProjectsApi = {
  /** A project's icon by the hash its view carries, a base64 PNG; null when the home has none. */
  icon: (hash: string) => Promise<{ png: string } | null>;
  /** Set a project's icon from a picture's base64 bytes, or clear it with null. */
  setIcon: (projectId: string, data: string | null) => Promise<unknown>;
  /** What a repository's move would do to who reads its organization's rules (docs/crew-orbits.md, "Project groups"). */
  previewGroups: (ask: ProjectGroupAsk) => Promise<ProjectGroupPreview>;
};

export type ForkUpdateApi = {
  /** Puts the card listing a stretch of the update graph in front (FORK.md, "Updating itself"). */
  showChanges: (ask: BuildChangesAsk) => Promise<{ cardId: string }>;
  /**
   * The programs the crew runs on every computer and their updates
   * (docs/devices.md, "Updating the programs the crew runs").
   */
  programs: {
    status: () => Promise<ProgramUpdatesView>;
    update: (request: ProgramUpdateRequest) => Promise<ProgramUpdatesView>;
  };
};
