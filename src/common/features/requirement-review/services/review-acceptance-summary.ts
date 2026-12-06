import type { RequirementReview, ReviewAcceptanceSummary, ReviewAcceptanceSummaryBatchItem, ReviewWorkspace } from "../types";
import { getCompletedReviewAcceptance } from "./review-acceptance";

export const REVIEW_ACCEPTANCE_SUMMARY_MAX_LENGTH = 1200;

export interface ReviewAcceptanceSummaryInput {
  title: string;
  items: {
    requirementId: string;
    title: string;
    criterion: string;
    note: string;
    failures: { note: string; repairNote: string }[];
  }[];
}

export interface ReviewAcceptanceSummaryTarget {
  taskId: string;
  approvedAt: string;
  versionCount: number;
  completedAt: string;
  input: ReviewAcceptanceSummaryInput;
}

export function countReviewAcceptanceSummaryBatchItems(items: readonly ReviewAcceptanceSummaryBatchItem[]) {
  const counts = { queued: 0, running: 0, saved: 0, skipped: 0, failed: 0 };
  for (const { status } of items) counts[status] += 1;
  return counts;
}

export function getReviewAcceptanceSummaryInput(run: RequirementReview): ReviewAcceptanceSummaryInput | undefined {
  const completed = getCompletedReviewAcceptance(run);
  if (!completed) return;

  return {
    title: run.title,
    items: completed.items.map(({ requirementId, title, criterion, note, history }) => ({
      requirementId,
      title,
      criterion,
      note,
      failures: (history ?? [])
        .filter(({ status }) => status === "failed")
        .map(({ note, repairNote }) => ({ note, repairNote: repairNote ?? "" })),
    })),
  };
}

export function getReviewAcceptanceSummaryTarget(run: RequirementReview): ReviewAcceptanceSummaryTarget | undefined {
  const { approvedAt, acceptanceCompletedAt } = run;
  if (run.archived || !approvedAt || !acceptanceCompletedAt || run.acceptanceSummary) return;
  const input = getReviewAcceptanceSummaryInput(run);
  if (!input) return;

  return { taskId: run.id, approvedAt, versionCount: run.versions.length, completedAt: acceptanceCompletedAt, input };
}

export function isCurrentReviewAcceptanceSummaryTarget(run: RequirementReview, target: ReviewAcceptanceSummaryTarget): boolean {
  if (run.id !== target.taskId || run.approvedAt !== target.approvedAt || run.versions.length !== target.versionCount ||
      run.acceptanceCompletedAt !== target.completedAt) return false;
  const current = getReviewAcceptanceSummaryTarget(run);
  return current !== undefined && JSON.stringify(current.input) === JSON.stringify(target.input);
}

export function saveWorkspaceAcceptanceSummary(
  workspace: ReviewWorkspace,
  target: ReviewAcceptanceSummaryTarget,
  summary: ReviewAcceptanceSummary,
): ReviewWorkspace {
  const run = workspace.runs.find(({ id }) => id === target.taskId);
  if (!run || !isCurrentReviewAcceptanceSummaryTarget(run, target)) return workspace;
  return {
    ...workspace,
    runs: workspace.runs.map((item) => item === run ? { ...run, acceptanceSummary: summary } : item),
  };
}

export function parseReviewAcceptanceSummaryText(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const text = value.trim();
  return text && text.length <= REVIEW_ACCEPTANCE_SUMMARY_MAX_LENGTH ? text : undefined;
}
