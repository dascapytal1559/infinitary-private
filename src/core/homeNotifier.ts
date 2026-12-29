import type { Card } from "@shared/cards";
import { postsNotice } from "@shared/notificationsSetting";
import { PHONE_PUSH_RELAY } from "@shared/phonePush";
import type { TaskBoard } from "@shared/tasks";
import type { HostCapabilities } from "./host";
import { authorAnswer } from "./notifications";
import { cardNotifiers } from "./phonePush";
import type { PhonePushKeys } from "./phonePushKey";
import { SomeoneHere } from "./someoneHere";
import type { CardStore } from "./storage/cardStore";
import type { SettingsStore } from "./storage/settingsStore";
import type { TaskService } from "./tasks/taskService";
import type { RepoRegistry } from "./workspace/repoRegistry";

/**
 * Home wiring for the card notifiers: Notification Center while the window is
 * not front (P2), and each paired phone that asked through Infinitary's relay
 * once nobody is at a computer showing this first mate (docs/phone-push.md).
 * The card/feed split is the noise filter, so feed lines never notify, and
 * e2e windows stay hidden and unfocused. A paired browser that asked is sent
 * the phones' moments, straight to its own push service.
 */
export function startHomeNotifier({
  host,
  settings,
  devices,
  relayUrl,
  phonePushKeys,
  remoteAccessSignal,
  browsers,
  tasks,
  repos,
  cardStore,
  stack,
  board,
  homeName,
  settle,
}: {
  host: Pick<HostCapabilities, "notifications">;
  settings: Pick<SettingsStore, "getNotifications">;
  devices: Parameters<typeof cardNotifiers>[0]["phones"];
  /** A stand-in relay for development and end-to-end runs; absent, Infinitary's own. */
  relayUrl: string | undefined;
  /** The Apple push key the transport signs a direct push with (docs/phone-push.md, "Direct pushes"). */
  phonePushKeys: Pick<PhonePushKeys, "has" | "send">;
  remoteAccessSignal?: () => AbortSignal;
  /** The paired browsers, sent to with no relay (docs/browser-door.md, "Notifications"). */
  browsers?: Parameters<typeof cardNotifiers>[0]["browsers"];
  tasks: Pick<TaskService, "get">;
  repos: Pick<RepoRegistry, "get">;
  cardStore: Pick<CardStore, "messages">;
  /** The stack the views draw, as it stands now (`EndedCards.stack`); read only once a card was offered. */
  stack: () => readonly Card[];
  /** The task board as a phone reads it, for the widget's facts each push carries; none before it is built. */
  board: () => TaskBoard | undefined;
  /** This computer's name as its devices show it, for the pushes of cards it wrote itself. */
  homeName: () => string;
  /** Broadcasts card changes still waiting to go (`cardNotifiers`). */
  settle: () => void;
}) {
  const someoneHere = new SomeoneHere();
  const notifier = cardNotifiers({
    notifications: host.notifications,
    someoneHere,
    switchedOn: (notice) => postsNotice(settings.getNotifications(), notice),
    phones: devices,
    relay: relayUrl ?? PHONE_PUSH_RELAY,
    appleKey: phonePushKeys,
    ...(remoteAccessSignal ? { remoteAccessSignal } : {}),
    ...(browsers ? { browsers } : {}),
    stack,
    board,
    homeName,
    settle,
    // The words' typed facts (INF-5030's plan): the task's project, its title
    // when the card shows its saved change story, and an author's answer.
    facts: (card, kind) => {
      const task = card.taskId ? tasks.get(card.taskId) : undefined;
      const story = task?.delivery?.presentation?.revisions.some(
        (revision) => revision.title === card.title,
      );
      return {
        project: task?.repoId ? repos.get(task.repoId)?.name : undefined,
        storyName: story ? task?.title : undefined,
        answer: kind === "reply" ? authorAnswer(cardStore.messages(card.id)) : undefined,
      };
    },
  });
  return { notifier, someoneHere };
}
