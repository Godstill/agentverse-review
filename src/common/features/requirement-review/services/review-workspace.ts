import {
  REVIEW_TASK_ACCEPTANCE_LABELS,
  type RequirementReview,
  type ReviewAcceptanceItem,
  type ReviewAcceptanceQueueItem,
  type ReviewRetestAdvice,
  type ReviewRetestQueueFilter,
  type ReviewTaskAcceptanceStage,
  type ReviewTaskSummary,
  type ReviewWorkspace,
} from "../types";
import {
  allReviewAcceptanceItemsPassed,
  getCompletedReviewAcceptance,
  getReviewAcceptanceItems,
  isSameAcceptanceAttempt,
  isSameRetestDraft,
  saveReviewAcceptance,
  saveReviewRetestAdvice,
  setReviewAcceptanceCompleted,
  setReviewAcceptanceRetestRequested,
} from "./review-acceptance";
import { deserializeReview } from "./review-clarifications";
import { readReviewRetestCompletedSteps } from "./review-retest-advice";

export function deserializeReviewWorkspace(serialized: string): ReviewWorkspace {
  const stored = JSON.parse(serialized) as ReviewWorkspace;
  const runs = stored.runs
    .map((run) => deserializeReview(JSON.stringify(run)))
    .filter((run): run is RequirementReview => run !== null);
  const activeRunId = stored.activeRunId === null
    ? null
    : runs.some((run) => run.id === stored.activeRunId) ? stored.activeRunId : runs[0]?.id ?? null;
  return { activeRunId, runs };
}

export function migrateLegacyReview(serialized: string | null): ReviewWorkspace {
  const run = serialized ? deserializeReview(serialized) : null;
  return { activeRunId: run?.id ?? null, runs: run ? [run] : [] };
}

export function getReviewTaskSummary(run: RequirementReview): ReviewTaskSummary {
  const summary = { id: run.id, title: run.title, versionCount: run.versions.length };
  const items = getReviewAcceptanceItems(run);
  if (items.length) {
    let acceptanceStage: ReviewTaskAcceptanceStage = "pending";
    if (items.some(({ status, retestRequestedAt }) => status === "failed" && !retestRequestedAt)) acceptanceStage = "repair";
    else if (items.some(({ status }) => status === "failed")) acceptanceStage = "retest";
    else if (getCompletedReviewAcceptance(run, items)) acceptanceStage = "completed";
    else if (allReviewAcceptanceItemsPassed(items)) acceptanceStage = "ready";
    return {
      ...summary,
      status: REVIEW_TASK_ACCEPTANCE_LABELS[acceptanceStage],
      acceptanceStage,
      ...(acceptanceStage === "completed" && run.acceptanceSummary && { hasAcceptanceSummary: true }),
    };
  }

  const latest = run.versions[run.versions.length - 1];
  const status = run.approvedAt ? "已确认"
    : run.initialReviewCancelled ? "评审已停止"
    : !latest ? "待分析"
    : latest.draft.questions.some((question) => question.blocking && question.status === "pending") ? "待澄清"
    : latest.draft.questions.some((question) => question.status === "answered") ? "待应用答复"
    : !latest.review ? "待评审"
    : latest.review.issues.some((issue) => issue.severity === "blocking") ? "待返修"
    : "待确认";
  return { ...summary, status };
}

function compareAcceptanceQueueTimes(first: ReviewAcceptanceQueueItem, second: ReviewAcceptanceQueueItem): number {
  if (first.queuedAt === second.queuedAt) return 0;
  if (!first.queuedAt) return 1;
  if (!second.queuedAt) return -1;
  return Date.parse(first.queuedAt) - Date.parse(second.queuedAt);
}

function isValidQueueTime(time?: string): time is string {
  return typeof time === "string" && Number.isFinite(Date.parse(time));
}

export function getReviewAcceptanceQueues(runs: readonly RequirementReview[]): {
  repairQueue: ReviewAcceptanceQueueItem[];
  retestQueue: ReviewAcceptanceQueueItem[];
} {
  const repairQueue: ReviewAcceptanceQueueItem[] = [];
  const retestQueue: ReviewAcceptanceQueueItem[] = [];

  for (const run of runs) {
    if (run.archived || run.acceptanceCompletedAt) continue;
    for (const item of getReviewAcceptanceItems(run)) {
      const { requirementId, title, status, recordedAt, retestRequestedAt, retestAdvice, retestCompletedSteps, retestDraft } = item;
      if (status !== "failed") continue;

      const queuedAt = retestRequestedAt || recordedAt;
      const hasValidTime = isValidQueueTime(queuedAt);
      if (retestRequestedAt && !hasValidTime) continue;

      const queue = retestRequestedAt ? retestQueue : repairQueue;
      queue.push({
        taskId: run.id,
        taskTitle: run.title,
        requirementId,
        requirementTitle: title,
        ...(hasValidTime && { queuedAt }),
        ...(retestRequestedAt && retestDraft && { retestDraftStatus: retestDraft.status }),
        ...(retestRequestedAt && retestAdvice && { retestProgress: {
          completed: readReviewRetestCompletedSteps(retestCompletedSteps, retestAdvice.steps.length).length,
          total: retestAdvice.steps.length,
        } }),
      });
    }
  }

  return {
    repairQueue: repairQueue.sort(compareAcceptanceQueueTimes),
    retestQueue: retestQueue.sort(compareAcceptanceQueueTimes),
  };
}

export function filterReviewRetestQueue(
  items: ReviewAcceptanceQueueItem[],
  filter: ReviewRetestQueueFilter,
): ReviewAcceptanceQueueItem[] {
  if (filter === "all") return items;
  if (filter === "drafts") return items.filter(({ retestDraftStatus }) => retestDraftStatus !== undefined);
  return items.filter(({ retestProgress }) => {
    if (filter === "needs-advice") return !retestProgress;
    if (!retestProgress) return false;
    const { completed, total } = retestProgress;
    const allStepsCompleted = total > 0 && completed === total;
    return filter === "complete" ? allStepsCompleted : !allStepsCompleted;
  });
}

export interface ReviewAcceptanceQueueTarget {
  kind: "repair" | "retest" | "retest-draft";
  taskId: string;
  requirementId: string;
  approvedAt: string;
  versionCount: number;
  failure: ReviewAcceptanceItem;
}

export function getReviewAcceptanceQueueTarget(
  run: RequirementReview,
  requirementId: string,
  kind: ReviewAcceptanceQueueTarget["kind"],
): ReviewAcceptanceQueueTarget | undefined {
  if (!run.approvedAt || run.archived || run.acceptanceCompletedAt) return;
  const failure = getReviewAcceptanceItems(run).find((item) => item.requirementId === requirementId);
  if (!failure || failure.status !== "failed") return;
  const eligible = kind === "repair"
    ? !failure.retestRequestedAt
    : isValidQueueTime(failure.retestRequestedAt) && (kind === "retest" ? !failure.retestAdvice : Boolean(failure.retestDraft));
  if (!eligible) return;

  return { kind, taskId: run.id, requirementId, approvedAt: run.approvedAt, versionCount: run.versions.length, failure };
}

export function isCurrentReviewAcceptanceQueueTarget(run: RequirementReview, target: ReviewAcceptanceQueueTarget): boolean {
  if (run.id !== target.taskId || run.approvedAt !== target.approvedAt || run.versions.length !== target.versionCount ||
      target.failure.requirementId !== target.requirementId) return false;
  const current = getReviewAcceptanceQueueTarget(run, target.requirementId, target.kind);
  if (!current || !isSameAcceptanceAttempt(current.failure, target.failure)) return false;
  if (target.kind === "repair") return true;
  if (current.failure.title !== target.failure.title || current.failure.criterion !== target.failure.criterion) return false;
  return target.kind !== "retest-draft" || isSameRetestDraft(current.failure.retestDraft, target.failure.retestDraft);
}

function updateWorkspaceBatch<T extends { taskId: string }>(
  workspace: ReviewWorkspace,
  targets: readonly T[],
  update: (run: RequirementReview, target: T) => RequirementReview,
): ReviewWorkspace {
  if (!targets.length) return workspace;
  const runsById = new Map(workspace.runs.map((run) => [run.id, run]));
  const updates = new Map<string, RequirementReview>();

  for (const target of targets) {
    const run = updates.get(target.taskId) ?? runsById.get(target.taskId);
    if (!run) return workspace;
    const updated = update(run, target);
    if (updated === run) return workspace;
    updates.set(run.id, updated);
  }

  return { ...workspace, runs: workspace.runs.map((run) => updates.get(run.id) ?? run) };
}

function updateReviewQueueBatch(
  workspace: ReviewWorkspace,
  targets: readonly ReviewAcceptanceQueueTarget[],
  kind: "repair" | "retest-draft",
  update: (run: RequirementReview, failure: ReviewAcceptanceItem) => RequirementReview,
): ReviewWorkspace {
  return updateWorkspaceBatch(workspace, targets, (run, target) =>
    target.kind === kind && isCurrentReviewAcceptanceQueueTarget(run, target) ? update(run, target.failure) : run);
}

export function handoffReviewRepairs(
  workspace: ReviewWorkspace,
  targets: readonly ReviewAcceptanceQueueTarget[],
): ReviewWorkspace {
  return updateReviewQueueBatch(workspace, targets, "repair", (run, failure) => setReviewAcceptanceRetestRequested(run, failure, true));
}

export function saveWorkspaceRetestDrafts(
  workspace: ReviewWorkspace,
  targets: readonly ReviewAcceptanceQueueTarget[],
): ReviewWorkspace {
  return updateReviewQueueBatch(workspace, targets, "retest-draft", (run, failure) => {
    const draft = failure.retestDraft;
    return draft ? saveReviewAcceptance(run, failure, draft.status, draft.note, draft.evidenceUrl) : run;
  });
}

export function saveWorkspaceRetestAdvice(
  workspace: ReviewWorkspace,
  target: ReviewAcceptanceQueueTarget,
  advice: ReviewRetestAdvice,
): ReviewWorkspace {
  const run = workspace.runs.find(({ id }) => id === target.taskId);
  if (!run || target.kind !== "retest" || !isCurrentReviewAcceptanceQueueTarget(run, target)) return workspace;
  const updated = saveReviewRetestAdvice(run, target.failure, advice);
  if (updated === run) return workspace;

  return { ...workspace, runs: workspace.runs.map((item) => item === run ? updated : item) };
}

export interface ReviewAcceptanceCompletionTarget {
  taskId: string;
  approvedAt: string;
  versionCount: number;
  items: ReviewAcceptanceItem[];
}

export function getReviewAcceptanceCompletionTarget(run: RequirementReview): ReviewAcceptanceCompletionTarget | undefined {
  if (!run.approvedAt || run.archived || run.acceptanceCompletedAt) return;
  const items = getReviewAcceptanceItems(run);
  if (!allReviewAcceptanceItemsPassed(items)) return;

  return { taskId: run.id, approvedAt: run.approvedAt, versionCount: run.versions.length, items };
}

export function isCurrentReviewAcceptanceCompletionTarget(run: RequirementReview, target: ReviewAcceptanceCompletionTarget): boolean {
  if (run.id !== target.taskId || run.approvedAt !== target.approvedAt || run.versions.length !== target.versionCount) return false;
  const current = getReviewAcceptanceCompletionTarget(run);
  if (!current || current.items.length !== target.items.length) return false;
  return current.items.every((item, index) => {
    const previous = target.items[index];
    return item.requirementId === previous.requirementId && item.title === previous.title && item.criterion === previous.criterion &&
      isSameAcceptanceAttempt(item, previous);
  });
}

export function completeWorkspaceAcceptances(
  workspace: ReviewWorkspace,
  targets: readonly ReviewAcceptanceCompletionTarget[],
): ReviewWorkspace {
  return updateWorkspaceBatch(workspace, targets, (run, target) =>
    isCurrentReviewAcceptanceCompletionTarget(run, target) ? setReviewAcceptanceCompleted(run, true) : run);
}
