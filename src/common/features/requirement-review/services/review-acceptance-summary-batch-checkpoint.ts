import {
  REVIEW_ACCEPTANCE_SUMMARY_BATCH_STATUS_LABELS,
  type RequirementReview,
  type ReviewAcceptanceSummary,
  type ReviewAcceptanceSummaryBatchItem,
} from "../types";
import { getReviewAcceptanceSummaryTarget, type ReviewAcceptanceSummaryTarget } from "./review-acceptance-summary";

const CHECKPOINT_KEY = "requirement-review.acceptance-summary-batch:v1";

export interface SavedBatchSummary {
  taskId: string;
  targetSignature: string;
  summarySignature: string;
}

export interface AcceptanceSummaryBatchCheckpoint {
  items: readonly ReviewAcceptanceSummaryBatchItem[];
  savedSummaries: readonly SavedBatchSummary[];
}

const EMPTY_CHECKPOINT: AcceptanceSummaryBatchCheckpoint = { items: [], savedSummaries: [] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isRestorableStatus(value: unknown): value is ReviewAcceptanceSummaryBatchItem["status"] {
  return typeof value === "string" && value !== "running" &&
    Object.prototype.hasOwnProperty.call(REVIEW_ACCEPTANCE_SUMMARY_BATCH_STATUS_LABELS, value);
}

function validateCheckpoint(value: unknown): AcceptanceSummaryBatchCheckpoint | undefined {
  if (!isRecord(value) || !Array.isArray(value.items) || !Array.isArray(value.savedSummaries)) return;

  const items: ReviewAcceptanceSummaryBatchItem[] = [];
  const statuses = new Map<string, ReviewAcceptanceSummaryBatchItem["status"]>();
  for (const item of value.items) {
    if (!isRecord(item)) return;
    const { taskId, title, status } = item;
    if (typeof taskId !== "string" || !taskId.trim() || typeof title !== "string" ||
        !isRestorableStatus(status) || statuses.has(taskId)) return;
    statuses.set(taskId, status);
    items.push({ taskId, title, status });
  }

  const savedSummaries: SavedBatchSummary[] = [];
  const savedIds = new Set<string>();
  for (const saved of value.savedSummaries) {
    if (!isRecord(saved)) return;
    const { taskId, targetSignature, summarySignature } = saved;
    if (typeof taskId !== "string" || statuses.get(taskId) !== "saved" || savedIds.has(taskId) ||
        typeof targetSignature !== "string" || !targetSignature.trim() ||
        typeof summarySignature !== "string" || !summarySignature.trim()) return;
    savedIds.add(taskId);
    savedSummaries.push({ taskId, targetSignature, summarySignature });
  }

  return { items, savedSummaries };
}

export function readAcceptanceSummaryBatchCheckpoint(): AcceptanceSummaryBatchCheckpoint {
  try {
    const serialized = sessionStorage.getItem(CHECKPOINT_KEY);
    return serialized === null ? EMPTY_CHECKPOINT : validateCheckpoint(JSON.parse(serialized)) ?? EMPTY_CHECKPOINT;
  } catch {
    return EMPTY_CHECKPOINT;
  }
}

export function writeAcceptanceSummaryBatchCheckpoint(checkpoint: AcceptanceSummaryBatchCheckpoint): void {
  const validated = validateCheckpoint(checkpoint);
  if (!validated) return;
  try {
    if (validated.items.length) sessionStorage.setItem(CHECKPOINT_KEY, JSON.stringify(validated));
    else sessionStorage.removeItem(CHECKPOINT_KEY);
  } catch {
    // The workbench can continue with its in-memory batch.
  }
}

function targetSignature({ taskId, approvedAt, versionCount, completedAt, input }: ReviewAcceptanceSummaryTarget): string {
  return JSON.stringify([taskId, approvedAt, versionCount, completedAt, input]);
}

function summarySignature({ text, model }: ReviewAcceptanceSummary): string {
  return JSON.stringify([text, model.provider, model.model, model.viaRelay]);
}

export function captureSavedBatchSummary(target: ReviewAcceptanceSummaryTarget, summary: ReviewAcceptanceSummary): SavedBatchSummary {
  return { taskId: target.taskId, targetSignature: targetSignature(target), summarySignature: summarySignature(summary) };
}

export function matchesSavedBatchSummary(run: RequirementReview, saved: SavedBatchSummary): boolean {
  const { acceptanceSummary } = run;
  if (run.id !== saved.taskId || !acceptanceSummary?.model || summarySignature(acceptanceSummary) !== saved.summarySignature) return false;
  const target = getReviewAcceptanceSummaryTarget({ ...run, acceptanceSummary: undefined });
  return target !== undefined && targetSignature(target) === saved.targetSignature;
}
