import type { ChangePresentation } from "@shared/changePresentation";
import { overridePasses } from "@shared/holds";
import { runWithCarried } from "@shared/liveValidation";
import { appTool } from "../axi/appToolWords";
import { verifyKeptValidationRunsSync } from "../pi/validationEvidence";
import type { TaskRecord } from "../storage/taskRecords";
import type { TaskService } from "../tasks/taskService";
import {
  carefulRepairValidation,
  currentCarefulApproval,
  routineRepairReviewDeferred,
} from "./carefulRepair";
import {
  deliveryProofOf,
  reviewCoversHead,
  storyValidationOf,
  validationSummaryOf,
} from "./reviewCarry";
import { atVersion } from "./storyRevisions";

/**
 * The story as its merge card shows it: each validation row names the kept
 * proof the record holds for it. Each log is named on the card, never read
 * into it: the log reader opens its kept file (the section's evidence partial).
 */
export function withKeptEvidence(
  story: ChangePresentation,
  current: ReturnType<typeof validationSummaryOf>,
): ChangePresentation {
  if (!story.liveValidation) return story;
  return {
    ...story,
    liveValidation: {
      ...story.liveValidation,
      rows: story.liveValidation.rows.map((row) => ({
        ...row,
        evidence: current?.rows.find((item) => item.id === row.id)?.evidence ?? [],
      })),
    },
  };
}

export class StoryValidation {
  constructor(
    private readonly tasks: Pick<TaskService, "get" | "policiesOf">,
    private readonly mediaDir: (taskId: string) => string,
  ) {}

  repairAttestationRequired(taskId: string, head: string): boolean {
    return currentCarefulApproval(this.tasks.get(taskId))?.attestationHead === head;
  }

  repairGate(taskId: string, head: string): boolean {
    return (
      this.repairAttestationRequired(taskId, head) || this.repairValidationRequired(taskId, head)
    );
  }

  repairValidationRequired(taskId: string, head: string): boolean {
    const record = this.tasks.get(taskId);
    return Boolean(record && routineRepairReviewDeferred(record, head));
  }

  /** The delivery whose live validation a story shows; none once a passed review is all it needed. */
  private shownDelivery(record: TaskRecord | undefined, head: string) {
    const proof = deliveryProofOf(this.tasks, record, head);
    return proof.unplanned && proof.ready ? undefined : record?.delivery;
  }

  validationAt(taskId: string, head: string) {
    const record = this.tasks.get(taskId);
    const factual = validationSummaryOf(this.shownDelivery(record, head), head);
    return factual?.verdict ? factual : (carefulRepairValidation(record, head) ?? factual);
  }

  storyValidation(taskId: string, head: string, rows: ChangePresentation["validationRows"]) {
    const record = this.tasks.get(taskId);
    const publicRows = storyValidationOf(this.shownDelivery(record, head), head, rows);
    if (publicRows?.verdict) return publicRows;
    const repair = carefulRepairValidation(record, head);
    if (!repair) return publicRows;
    return {
      ...repair,
      rows: repair.rows.map((row) => {
        const recorded = rows?.find((item) => item.id === row.id);
        if (!recorded) throw new Error("Give each earlier validation scenario a public row.");
        return { ...row, evidence: [], action: recorded.scenario, reason: recorded.evidence };
      }),
      approvals: undefined,
    };
  }

  atRepairVersion(story: ChangePresentation, head: string, applicability: string) {
    const next = atVersion(story, head, applicability);
    return this.repairGate(story.taskId, head)
      ? { ...next, liveValidation: this.storyValidation(story.taskId, head, next.validationRows) }
      : next;
  }

  currentValidation(taskId: string, story: ChangePresentation) {
    const record = this.tasks.get(taskId);
    const delivery = record?.delivery;
    const current = this.validationAt(taskId, story.head);
    const repair = carefulRepairValidation(record, story.head);
    const approval = currentCarefulApproval(record);
    if (repair && approval) {
      const state = delivery?.liveValidation;
      const runs = new Set(
        state?.runs
          .filter((run) => run.revision === approval.proofRevision || run.head === story.head)
          .flatMap((run) => runWithCarried(state, run)),
      );
      verifyKeptValidationRunsSync([...runs], this.mediaDir(taskId), taskId);
    }
    if (this.repairValidationRequired(taskId, story.head) && !current?.verdict && !repair)
      throw new Error(
        "The repair needs a verified declaration and completed validation before delivery.",
      );
    if (
      this.repairAttestationRequired(taskId, story.head) &&
      (!current?.verdict || !reviewCoversHead(delivery, story.head))
    )
      throw new Error(
        "The project requires a current-version Careful attestation. Only independent review and accepted proof of this version can supply it.",
      );
    if (!current?.verdict && !this.repairValidationRequired(taskId, story.head)) {
      // INF-3883: the captain's recorded override passes the proof hold at
      // this version, so the card shows the story's table as it reads now.
      if (overridePasses(this.tasks.get(taskId)?.delivery, "proof", story.head)) return current;
      // INF-3717 piece 1: the refusal names which part of acceptance is
      // missing and who supplies it; a new story changes none of them.
      const acceptance = deliveryProofOf(this.tasks, record, story.head);
      if (acceptance.ready)
        throw new Error(
          `The independent review passed after this story was prepared, and no live validation was planned. Prepare the story again at this version with ${appTool("prepare_change")}, publish it where the branch is pushed, then show its revision.`,
        );
      throw new Error(
        `Live validation is not accepted for this version, so preparing the story again changes nothing yet. Missing: ${acceptance.missing ?? acceptance.reason}`,
      );
    }
    if (
      !current ||
      current.revision !== story.liveValidation?.revision ||
      current.label !== story.liveValidation.label
    )
      throw new Error(
        `${current?.verdict ? `Live validation was accepted (run ${current.revision}, ${current.label}) after this story was prepared${story.liveValidation ? ` from run ${story.liveValidation.revision}, ${story.liveValidation.label}` : ""}.` : "The repair validation record changed after this story was prepared."} Prepare the story again at this version with ${appTool("prepare_change")}, publish it where the branch is pushed, then show its revision.`,
      );
    return current;
  }
}
