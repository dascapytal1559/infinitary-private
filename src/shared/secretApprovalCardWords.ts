import { formatList, formatNumber } from "./i18n/format.ts";
import * as m from "./i18n/messages.generated.ts";

/** Captain's bounded-read choice, shared by enforcement and its visible permission label. */
export const SHORT_READ_SECONDS = 600;
export const SHORT_READ_USES = 20;

/**
 * Why Always allow's decision was not saved after its run began: the
 * decisions changed in between (`changed`), the system's store answered
 * locked (`locked`) or could not be reached (`unavailable`), the confirmation
 * ran out before the run started (`late`), or the write failed with its
 * outcome unknown (`unconfirmed`).
 */
export type SecretDecisionNotKept = "changed" | "locked" | "unavailable" | "late" | "unconfirmed";

const NOT_KEPT_WORDS: Record<SecretDecisionNotKept, () => string> = {
  changed: () => m.secretsApprovalNotKept(),
  locked: () => m.secretsApprovalNotKeptLocked(),
  unavailable: () => m.secretsApprovalNotKeptUnavailable(),
  late: () => m.secretsApprovalNotKeptLate(),
  unconfirmed: () => m.secretsApprovalNotKeptUnconfirmed(),
};

/**
 * The secrets an approval card's title names, in the person's language:
 * one or two by name, more by count (`secretsNamed` is the English the crew reads).
 */
export function secretsNamedWords(names: readonly string[]): string {
  if (names.length > 2) return m.secretsApprovalNamedMany({ count: names.length });
  if (names.length === 2)
    return m.secretsApprovalNamedTwo({ first: names[0] as string, second: names[1] as string });
  return m.secretsApprovalNamedOne({ name: names[0] ?? "" });
}

/**
 * The approval card's own words (INF-1690's plan, piece 2): its title names the
 * secrets and who asks, its body says who asks, what runs and why, and its
 * answers include the two decisions a person can save.
 */
export const SECRET_APPROVAL_CARD_WORDS = {
  /** A service's use: who asks, the task's title in quotes, or Infinitary itself when no task asked. */
  title: (secrets: string, task: string | null) =>
    task ? m.secretsApprovalTitleTask({ secrets, task }) : m.secretsApprovalTitleApp({ secrets }),
  /**
   * A program's run names the program, which receives the secrets; the task
   * stays in the line above the title (INF-7339's plan).
   */
  titleProgram: (names: readonly string[], program: string) =>
    names.length === 1
      ? m.secretsApprovalTitleProgramOne({ name: names[0] ?? "", program })
      : m.secretsApprovalTitleProgram({ secrets: secretsNamedWords(names), program }),
  /** Under the reason when no task asked, since the meta line then names none. */
  get askedApp() {
    return m.secretsApprovalAskedApp();
  },
  /** The open rows' labels, one fact each. */
  get secret() {
    return m.secretsApprovalSecret();
  },
  get secrets() {
    return m.secretsApprovalSecrets();
  },
  get goesIn() {
    return m.secretsApprovalGoesIn();
  },
  get runs() {
    return m.secretsApprovalRuns();
  },
  /** The computer that runs work a program runs on, when it is not the home (docs/secrets.md, "On a computer that runs work"). */
  get on() {
    return m.secretsApprovalComputer();
  },
  get sends() {
    return m.secretsApprovalSends();
  },
  get request() {
    return m.secretsApprovalRequest();
  },
  /** The reason row's label: the crewmate's when a task asked, otherwise its own. */
  reason: (task: string | null) =>
    task ? m.secretsApprovalReasonCrewmate() : m.secretsApprovalReason(),
  /** One line per allow button, beside its label, saying what that button covers. */
  get once() {
    return m.secretsApprovalOnce();
  },
  /** Allow for this task's line: any program in the task, with these secrets, until it closes. */
  task: (many: boolean) => (many ? m.secretsApprovalTaskMany() : m.secretsApprovalTaskOne()),
  /** The same line for a run on a computer that runs work, which the allowance covers only there. */
  taskOn: (many: boolean, computer: string) =>
    many ? m.secretsApprovalTaskManyOn({ computer }) : m.secretsApprovalTaskOneOn({ computer }),
  /** For this project's line: any task of the project, until the person ends it. */
  project: (project: string) => m.allowDetailProject({ project }),
  get read() {
    return m.secretsApprovalRead({ uses: SHORT_READ_USES });
  },
  get always() {
    return m.secretsApprovalAlways();
  },
  /** Follows `keep` on a card that offers Always allow (the approved plan's warning). */
  get alwaysCap() {
    return m.secretsApprovalAlwaysCap();
  },
  /** The muted line under the button lines: what still holds whichever yes it is. */
  keep: (many: boolean) => (many ? m.secretsApprovalKeepMany() : m.secretsApprovalKeepOne()),
  get never() {
    return m.secretsApprovalNever();
  },
  get checked() {
    return m.secretsApprovalChecked();
  },
  get confirm() {
    return m.secretsApprovalConfirm();
  },
  /**
   * In place of the allows when this computer cannot confirm the person and no
   * phone, Mac or Windows PC approves secret uses: why, and what lets it.
   */
  cannotConfirm: (noPassword: boolean, noSensor: boolean) =>
    noPassword
      ? m.secretsApprovalCannotConfirmNoPassword()
      : noSensor
        ? m.secretsApprovalCannotConfirmNoSensor()
        : m.secretsApprovalCannotConfirm(),
  /**
   * When this computer cannot confirm the person but an enrolled phone, Mac or Windows PC
   * can allow once: names each enrolled device by its label, so the person
   * knows which one the use waits on.
   */
  confirmElsewhere: (devices: readonly string[]) =>
    m.secretsApprovalConfirmElsewhere({ devices: formatList(devices, "or") }),
  /** The system's own confirmation, which names what one Allow covers. */
  get confirmOnce() {
    return m.secretsApprovalConfirmOnce();
  },
  get confirmAlways() {
    return m.secretsApprovalConfirmAlways();
  },
  get confirmTask() {
    return m.secretsApprovalConfirmTask();
  },
  confirmProject: (project: string) => m.secretsApprovalConfirmProject({ project }),
  get confirmRead() {
    return m.secretsApprovalConfirmRead({
      minutes: formatNumber(SHORT_READ_SECONDS / 60),
      uses: SHORT_READ_USES,
    });
  },
  get allowed() {
    return m.secretsApprovalAllowed();
  },
  /**
   * Said once Always allow's run has begun and its decision was not saved
   * (docs/secrets.md, "Saved decisions"). Only `changed` blames the
   * person's decisions; after `unconfirmed` Secrets stays unavailable until
   * Infinitary restarts, and the restart settles whether the save took.
   */
  notKept: (why: SecretDecisionNotKept) => NOT_KEPT_WORDS[why](),
  /** Said in a use card's thread when a click cannot go ahead. */
  get gone() {
    return m.secretsApprovalGone();
  },
  get locked() {
    return m.secretsApprovalLocked();
  },
  get unconfirmed() {
    return m.secretsApprovalUnconfirmed();
  },
  get changed() {
    return m.secretsApprovalChanged();
  },
  /** The labels screen readers hear for the card's lists. */
  get listSecrets() {
    return m.secretsApprovalListSecrets();
  },
  get listRequest() {
    return m.secretsApprovalListRequest();
  },
  get listChecked() {
    return m.secretsApprovalListChecked();
  },
  get listAllows() {
    return m.secretsApprovalListAllows();
  },
};
