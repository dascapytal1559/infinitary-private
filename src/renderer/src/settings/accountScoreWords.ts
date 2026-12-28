import { type AccountScore, shownScore } from "@shared/accountScores";
import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { QuotaProviderView, QuotaSnapshotView } from "@shared/quota";

/** An account's score as its row draws it, on the computer and the phone alike (docs/quota.md, "An account's score"). */
export type ScoreView = {
  /** The figure, or a dash while there is none to rank by. */
  text: string;
  /** The word before the figure of the account a new ordinary task gets. */
  next?: string;
  /** `quiet` reads apart from the scores that compete: a dash, a 0, or an account no level uses. */
  tone: "next" | "ranked" | "quiet";
  /** What the figure means, in full sentences, shown on rest and read out. */
  label: string;
};

/** The home's score for one account; `deviceId` names a computer that runs work, and its absence the home. */
export function accountScoreOf(
  snapshot: Pick<QuotaSnapshotView, "accountScores"> | null | undefined,
  accountId: string,
  deviceId?: string,
): AccountScore | undefined {
  return snapshot?.accountScores?.find(
    (score) => score.accountId === accountId && score.deviceId === deviceId,
  );
}

function figure(score: number): string {
  const { value, decimals } = shownScore(score);
  return formatNumber(value, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function percent(points: number): string {
  return formatNumber(points / 100, { style: "percent", maximumFractionDigits: 1 });
}

export function scoreView(score: AccountScore, row: QuotaProviderView | undefined): ScoreView {
  const windowName = (id: string) => row?.windows.find((window) => window.id === id)?.label ?? id;
  const text = score.score === undefined ? "—" : figure(score.score);
  const facts = [
    score.keptForFirstMate
      ? m.settingsSubscriptionsScoreKeptLabel()
      : score.score === undefined
        ? m.settingsSubscriptionsScoreUnreadLabel()
        : score.spent
          ? m.settingsSubscriptionsScoreSpentLabel({ score: text })
          : score.windowId === undefined
            ? m.settingsSubscriptionsScoreLabel({ score: text })
            : m.settingsSubscriptionsScoreFromLabel({
                score: text,
                window: windowName(score.windowId),
              }),
    score.next ? m.settingsSubscriptionsScoreNextLabel() : undefined,
    score.namedOnly ? m.settingsSubscriptionsScoreNamedOnlyLabel() : undefined,
    score.tasks > 0
      ? score.points > 0
        ? m.settingsSubscriptionsScoreTasksSetAside({
            count: score.tasks,
            points: percent(score.points),
          })
        : m.settingsSubscriptionsScoreTasks({ count: score.tasks })
      : undefined,
    ...(score.others ?? []).map((other) => {
      const words = { window: windowName(other.windowId), score: figure(other.score) };
      return other.namedOnly
        ? m.settingsSubscriptionsScoreOtherNamed(words)
        : m.settingsSubscriptionsScoreOther(words);
    }),
  ];
  return {
    text,
    ...(score.next ? { next: m.settingsSubscriptionsScoreNext() } : {}),
    tone: score.next
      ? "next"
      : score.score === undefined || score.spent || score.score === 0 || score.namedOnly
        ? "quiet"
        : "ranked",
    label: facts.filter(Boolean).join(" "),
  };
}
