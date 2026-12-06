import type {
  RequirementReview,
  ReviewAcceptanceEntry,
  ReviewAcceptanceItem,
  ReviewAcceptanceResult,
  ReviewAcceptanceStatus,
  ReviewRetestAdvice,
  ReviewRetestDraft,
} from "../types";
import { isVersionReadyForApproval } from "./review-clarifications";
import { readReviewRetestCompletedSteps } from "./review-retest-advice";

export function isReviewAcceptanceStatus(value: unknown): value is ReviewAcceptanceStatus {
  return value === "pending" || value === "passed" || value === "failed";
}

export function parseReviewAcceptanceEvidenceUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const input = value.trim();
  if (!/^https?:\/\/[^/]/i.test(input) || /[\s\\]/.test(input)) return;
  try {
    const url = new URL(input);
    if (url.username || url.password) return;
    return url.href;
  } catch {
    return;
  }
}

export class ReviewAcceptanceEvidenceError extends Error {
  constructor() {
    super("证据链接须为完整的 HTTP 或 HTTPS 地址，且不能包含用户名或密码。");
  }
}

function readEnteredEvidenceUrl(status: ReviewAcceptanceStatus, evidence?: string): string | undefined {
  if (status === "pending") return;
  const evidenceUrl = parseReviewAcceptanceEvidenceUrl(evidence);
  if (evidence?.trim() && !evidenceUrl) throw new ReviewAcceptanceEvidenceError();
  return evidenceUrl;
}

export function isSameRetestDraft(current?: ReviewRetestDraft, previous?: ReviewRetestDraft): boolean {
  return current?.status === previous?.status && current?.note === previous?.note &&
    current?.evidenceUrl === previous?.evidenceUrl;
}

function normalizeEvidence<T extends ReviewAcceptanceEntry>(entry: T): T {
  if (entry.evidenceUrl === undefined) return entry;
  const evidenceUrl = entry.status === "pending" ? undefined : parseReviewAcceptanceEvidenceUrl(entry.evidenceUrl);
  if (evidenceUrl === entry.evidenceUrl) return entry;

  const normalized = { ...entry };
  if (evidenceUrl) normalized.evidenceUrl = evidenceUrl;
  else delete normalized.evidenceUrl;
  return normalized;
}

export function getReviewAcceptanceItems(run?: RequirementReview | null): ReviewAcceptanceItem[] {
  const version = run?.versions[run.versions.length - 1];
  if (!run?.approvedAt || !version || !isVersionReadyForApproval(version)) return [];

  const results = new Map(run.acceptanceResults?.map((result) => [result.requirementId, result]));
  return version.draft.requirements.map(({ id, title, acceptance }) => {
    const result = results.get(id) ?? { requirementId: id, status: "pending" as const, note: "" };
    return {
      ...normalizeEvidence(result),
      ...(result.history && { history: result.history.map(normalizeEvidence) }),
      title,
      criterion: acceptance,
    };
  });
}

export function allReviewAcceptanceItemsPassed(items: readonly ReviewAcceptanceItem[]): boolean {
  return items.length > 0 && items.every(({ status }) => status === "passed");
}

export function getCompletedReviewAcceptance(run: RequirementReview, items?: readonly ReviewAcceptanceItem[]) {
  const completedAt = run.acceptanceCompletedAt;
  if (typeof completedAt !== "string" || !Number.isFinite(Date.parse(completedAt))) return;

  const acceptanceItems = items ?? getReviewAcceptanceItems(run);
  if (allReviewAcceptanceItemsPassed(acceptanceItems)) return { completedAt, items: acceptanceItems };
}

export function setReviewAcceptanceCompleted(run: RequirementReview, completed: boolean): RequirementReview {
  if (!run.approvedAt || run.archived || Boolean(run.acceptanceCompletedAt) === completed) return run;
  if (completed && !allReviewAcceptanceItemsPassed(getReviewAcceptanceItems(run))) return run;

  const next = { ...run };
  if (completed) next.acceptanceCompletedAt = new Date().toISOString();
  else delete next.acceptanceCompletedAt;
  delete next.acceptanceSummary;
  return next;
}

export function saveReviewAcceptance(
  run: RequirementReview,
  attempt: ReviewAcceptanceResult,
  status: ReviewAcceptanceStatus,
  note: string,
  evidence?: string,
): RequirementReview {
  if (run.archived || run.acceptanceCompletedAt || !isReviewAcceptanceStatus(status)) return run;

  const { requirementId } = attempt;
  const item = getReviewAcceptanceItems(run).find((entry) => entry.requirementId === requirementId);
  if (!item || !isSameAcceptanceAttempt(item, attempt) || !isSameRetestDraft(item.retestDraft, attempt.retestDraft)) return run;
  const trimmed = note.trim();
  const evidenceUrl = readEnteredEvidenceUrl(status, evidence);
  if (!item.retestRequestedAt && item.status === status && item.note === trimmed && item.evidenceUrl === evidenceUrl) return run;

  const results = run.acceptanceResults ?? [];
  const result: ReviewAcceptanceResult = {
    requirementId, status, note: trimmed, recordedAt: new Date().toISOString(),
    ...(evidenceUrl && { evidenceUrl }),
  };
  if (results.some((entry) => entry.requirementId === requirementId)) {
    const { status, note, recordedAt, evidenceUrl, repairNote, retestRequestedAt, retestAdvice, retestCompletedSteps } = item;
    result.history = [...(item.history ?? []), {
      status, note, ...(recordedAt && { recordedAt }), ...(repairNote && { repairNote }),
      ...(evidenceUrl && { evidenceUrl }),
      ...(retestRequestedAt && { retestRequestedAt }),
      ...(retestAdvice && { retestAdvice }),
      ...(retestCompletedSteps?.length && { retestCompletedSteps }),
    }];
  }
  const acceptanceResults = [...results.filter((result) => result.requirementId !== requirementId), result];
  return { ...run, acceptanceResults };
}

export function isSameAcceptanceAttempt(current: ReviewAcceptanceResult, previous: ReviewAcceptanceResult): boolean {
  return current.status === previous.status && current.recordedAt === previous.recordedAt &&
    current.note === previous.note && current.evidenceUrl === previous.evidenceUrl &&
    current.repairNote === previous.repairNote && current.retestRequestedAt === previous.retestRequestedAt &&
    current.history?.length === previous.history?.length;
}

function updateCurrentFailure(
  run: RequirementReview,
  failure: ReviewAcceptanceResult,
  update: (current: ReviewAcceptanceResult) => ReviewAcceptanceResult,
): RequirementReview {
  if (run.archived || run.acceptanceCompletedAt || failure.status !== "failed") return run;

  const current = getReviewAcceptanceItems(run).find(({ requirementId }) => requirementId === failure.requirementId);
  if (!current || !isSameAcceptanceAttempt(current, failure)) return run;

  const results = run.acceptanceResults ?? [];
  const entry = results.find(({ requirementId }) => requirementId === current.requirementId);
  if (!entry) return run;
  const updated = update(entry);
  if (updated === entry) return run;
  return { ...run, acceptanceResults: results.map((item) => item === entry ? updated : item) };
}

export function saveReviewRetestDraft(
  run: RequirementReview,
  failure: ReviewAcceptanceResult,
  draft: ReviewRetestDraft,
): RequirementReview {
  if (!isReviewAcceptanceStatus(draft.status)) return run;
  return updateCurrentFailure(run, failure, (entry) => {
    if (!entry.retestRequestedAt || !isSameRetestDraft(entry.retestDraft, failure.retestDraft)) return entry;

    const evidenceUrl = readEnteredEvidenceUrl(draft.status, draft.evidenceUrl);
    const normalized = { status: draft.status, note: draft.note.trim(), ...(evidenceUrl && { evidenceUrl }) };
    return isSameRetestDraft(entry.retestDraft, normalized) ? entry : { ...entry, retestDraft: normalized };
  });
}

function applyRepairNote(entry: ReviewAcceptanceResult, repairNote: string): ReviewAcceptanceResult {
  if (repairNote === (entry.repairNote ?? "")) return entry;
  const updated = { ...entry };
  if (repairNote) updated.repairNote = repairNote;
  else delete updated.repairNote;
  delete updated.retestAdvice;
  delete updated.retestCompletedSteps;
  return updated;
}

export function saveReviewAcceptanceRepair(
  run: RequirementReview,
  failure: ReviewAcceptanceResult,
  note: string,
): RequirementReview {
  const repairNote = note.trim();
  return updateCurrentFailure(run, failure, (entry) => applyRepairNote(entry, repairNote));
}

export function setReviewAcceptanceRetestRequested(
  run: RequirementReview,
  failure: ReviewAcceptanceResult,
  requested: boolean,
  repairNote?: string,
): RequirementReview {
  const trimmed = repairNote?.trim();
  if (repairNote !== undefined && (!requested || !trimmed)) return run;

  return updateCurrentFailure(run, failure, (entry) => {
    if (Boolean(entry.retestRequestedAt) === requested) return entry;
    if (!requested && !isSameRetestDraft(entry.retestDraft, failure.retestDraft)) return entry;
    const updated = { ...(trimmed ? applyRepairNote(entry, trimmed) : entry) };
    if (requested) updated.retestRequestedAt = new Date().toISOString();
    else {
      delete updated.retestRequestedAt;
      delete updated.retestAdvice;
      delete updated.retestCompletedSteps;
      delete updated.retestDraft;
    }
    return updated;
  });
}

export function saveReviewRetestAdvice(
  run: RequirementReview,
  failure: ReviewAcceptanceResult,
  advice: ReviewRetestAdvice,
): RequirementReview {
  return updateCurrentFailure(run, failure, (entry) => {
    if (!entry.retestRequestedAt) return entry;
    const updated = { ...entry, retestAdvice: advice };
    delete updated.retestCompletedSteps;
    return updated;
  });
}

function isSameRetestAdvice(current: ReviewRetestAdvice, previous: ReviewRetestAdvice): boolean {
  return current.model.provider === previous.model.provider && current.model.model === previous.model.model &&
    Boolean(current.model.viaRelay) === Boolean(previous.model.viaRelay) && current.expected === previous.expected &&
    current.steps.length === previous.steps.length && current.steps.every((step, index) => step === previous.steps[index]);
}

export function setReviewRetestStepCompleted(
  run: RequirementReview,
  failure: ReviewAcceptanceResult,
  stepIndex: number,
  completed: boolean,
): RequirementReview {
  const advice = failure.retestAdvice;
  if (!advice || !Number.isInteger(stepIndex) || stepIndex < 0 || stepIndex >= advice.steps.length) return run;

  return updateCurrentFailure(run, failure, (entry) => {
    if (!entry.retestRequestedAt || !entry.retestAdvice || !isSameRetestAdvice(entry.retestAdvice, advice)) return entry;
    const steps = readReviewRetestCompletedSteps(entry.retestCompletedSteps, advice.steps.length);
    if (steps.includes(stepIndex) === completed) return entry;

    const updated = { ...entry };
    const nextSteps = completed ? [...steps, stepIndex].sort((first, second) => first - second)
      : steps.filter((index) => index !== stepIndex);
    if (nextSteps.length) updated.retestCompletedSteps = nextSteps;
    else delete updated.retestCompletedSteps;
    return updated;
  });
}
