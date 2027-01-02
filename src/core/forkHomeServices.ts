import type { QuotaSnapshotView } from "@shared/quota";
import { AdvocateGuess } from "./advocate/advocateGuess";
import { ApnsClient } from "./apnsClient";
import type { CallSounds } from "./call/callSounds";
import type { AccountScores } from "./computers/accountScores";
import { startHomeAccountScores } from "./computers/homeAccountScores";
import { ComputerPictures } from "./devices/computerPictures";
import type { DevicePairing } from "./devices/pairing";
import type { CoreEventSink } from "./events";
import type { ForgeSignIns } from "./forge/signIns";
import type { startHomeProjects } from "./homeProjects";
import type { HostAppInfo } from "./host";
import type { SavedOutsideData } from "./integrations/savedOutsideData";
import type { CrewSessions } from "./orchestrator/crewSessions";
import type { Ticker } from "./orchestrator/ticker";
import type { AppPaths } from "./paths";
import { type PhonePushKeys, type PhonePushKeysDeps, phonePushKeys } from "./phonePushKey";
import { ComputerReadings } from "./placed/computerReadings";
import { programsListAt } from "./programs/programsList";
import { homeProgramUpdates } from "./programUpdates/homeProgramUpdates";
import type { AppDatabase } from "./storage/db";
import { beginUnpacking } from "./storage/packedSessions";
import type { SettingsStore } from "./storage/settingsStore";
import { startClosedConversations } from "./tasks/closedConversations";
import { BuildChanges, type BuildChangesCards } from "./update/buildChanges";
import { forkResourcesOf, readForkBuild } from "./update/forkUpdates";
import type { ProjectGroups } from "./workspace/projectGroups";

type ProjectsArgs = Parameters<typeof startHomeProjects>[0];
type StartedProjects = Parameters<ProjectsArgs["started"]>[0];
type ScoreArgs = Omit<Parameters<typeof startHomeAccountScores>[0], "emit" | "now">;
type ConversationArgs = Pick<Parameters<typeof startClosedConversations>[0], "tasks"> & {
  supervisor: { sessions: Pick<CrewSessions, "conversationHeld"> };
};

/**
 * The services only this fork starts (FORK.md), wired here so `services.ts`
 * keeps upstream's lines where upstream has them.
 */
export function startForkHomeServices({
  app,
  db,
  paths,
  settings,
  emit,
  ticker,
}: {
  app: HostAppInfo;
  db: AppDatabase;
  paths: Pick<AppPaths, "advocateMarksFile" | "crewmatesDir" | "userData">;
  settings: SettingsStore;
  emit: CoreEventSink;
  ticker: Pick<Ticker, "now" | "register">;
}) {
  const { now } = ticker;
  // Before the start's first read of a conversation: a record opened again in this process is read as before.
  beginUnpacking(paths.crewmatesDir);
  // A week of each computer's readings, kept from the shared feed's pushes.
  const computerReadings = new ComputerReadings({ db });
  const advocateGuess = new AdvocateGuess({
    file: paths.advocateMarksFile,
    settings,
    changed: (view) => emit("inf:advocate-guess", view),
  });
  advocateGuess.start();
  let pushKeys: PhonePushKeys | undefined;
  let projects: StartedProjects | undefined;
  // They read the account pick, so they exist only once routing and the computers' sign-ins do.
  let accountScores: AccountScores | undefined;
  let buildChanges: BuildChanges | undefined;
  let stopClosedConversations: (() => Promise<void>) | undefined;
  return {
    computerReadings,
    /** The push key the notifier signs with; none until Secrets' keys are built. */
    phonePushKeys: {
      has: () => pushKeys?.has() ?? false,
      send: async (request) => (pushKeys ? pushKeys.send(request) : { failed: "no-key" }),
    } satisfies Pick<PhonePushKeys, "has" | "send">,
    /** The Apple push key behind direct phone pushes (docs/phone-push.md, "Direct pushes"). */
    keepPushKeys(secrets: PhonePushKeysDeps["secrets"]): void {
      pushKeys = phonePushKeys({ secrets, settings, apns: new ApnsClient() });
    },
    groups: () => projects?.projectGroups,
    /**
     * `startHomeProjects`' arguments that only this fork's project groups and icons read. The kept
     * sign-in names its login before its first health read, so the person's own projects never ring
     * together at start.
     */
    projectArgs: (
      probe: ProjectsArgs["probe"],
      knowledge: ProjectsArgs["knowledge"],
      forgeSignIns: Pick<ForgeSignIns, "signInOn">,
      taskFacts: { groupOf?: (projectId: string) => ReturnType<ProjectGroups["ringOf"]> },
    ) => ({
      probe,
      knowledge,
      store: settings,
      signedInAs: (host: string) => forgeSignIns.signInOn(host)?.login ?? null,
      started(value: StartedProjects) {
        projects = value;
        taskFacts.groupOf = (projectId) => value.projectGroups.ringOf(projectId);
      },
    }),
    ownersChanged: () => projects?.ownersChanged(),
    /**
     * Starts what needs the crew and its cards: each account's score in Settings
     * (docs/quota.md, "An account's score"), the card of what a build brings and the pass that
     * compresses closed tasks' conversations (docs/saved-data/compressed-conversations.md).
     */
    crewStarted(
      parts: ScoreArgs & ConversationArgs & { supervisor: { cards: BuildChangesCards } },
      savedOutsideData: Pick<SavedOutsideData, "holdsWords">,
    ): void {
      const { tasks, supervisor } = parts;
      accountScores = startHomeAccountScores({ ...parts, emit, now });
      const resources = forkResourcesOf(app, process.env);
      buildChanges = new BuildChanges({
        build: resources ? readForkBuild(resources, app.userDataDir) : null,
        cards: supervisor.cards,
        now,
      });
      buildChanges.start(ticker);
      stopClosedConversations = startClosedConversations(
        {
          paths,
          tasks,
          held: (taskId) => supervisor.sessions.conversationHeld(taskId),
          holdsOutsideWords: (file) => savedOutsideData.holdsWords(file),
        },
        ticker,
      );
    },
    /** A new allowance reading as pages are sent it. */
    scored: (snapshot: QuotaSnapshotView) => accountScores?.landed(snapshot) ?? snapshot,
    /** The fork's own entries among the services the home hands out. */
    services({
      standIns,
      devices,
      host,
      ...programs
    }: Omit<Parameters<typeof homeProgramUpdates>[0], "releasesOrigin" | "devices"> & {
      devices: DevicePairing;
      host: { mediaProbe?: ProjectsArgs["probe"] };
      standIns: { programReleasesUrl?: string };
    }) {
      if (!pushKeys || !projects || !accountScores || !buildChanges || !stopClosedConversations)
        throw new Error("The fork's services are not started yet.");
      return {
        buildChanges,
        accountScores,
        stopClosedConversations,
        phonePushKeys: pushKeys,
        advocateGuess,
        computerPictures: new ComputerPictures({ devices, probe: host.mediaProbe }),
        programUpdates: homeProgramUpdates({
          ...programs,
          devices: () => devices.list(),
          releasesOrigin: standIns.programReleasesUrl,
        }),
        programs: programsListAt(),
        projectIcons: projects.projectIcons,
        projectGroups: projects.projectGroups,
      };
    },
    stop(updates: { dispose?: () => void }, callSounds: Pick<CallSounds, "stop">): void {
      // A build of the fork stops any build it is making.
      updates.dispose?.();
      callSounds.stop();
      // The minute under way is kept as far as it went.
      computerReadings.dispose();
      accountScores?.dispose();
      advocateGuess.dispose();
    },
  };
}
