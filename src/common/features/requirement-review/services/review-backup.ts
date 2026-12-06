import { SupportedAIProvider } from "@/common/types/ai";
import type {
  RequirementItem,
  RequirementReview,
  ReviewAcceptanceEntry,
  ReviewAcceptanceResult,
  ReviewIssue,
  ReviewModel,
  ReviewQuestion,
  ReviewRetestDraft,
  ReviewVersion,
  ReviewWorkspace,
} from "../types";
import {
  allReviewAcceptanceItemsPassed,
  getReviewAcceptanceItems,
  isReviewAcceptanceStatus,
  parseReviewAcceptanceEvidenceUrl,
} from "./review-acceptance";
import { readReviewAcceptanceCases } from "./review-acceptance-cases";
import { parseReviewAcceptanceSummaryText } from "./review-acceptance-summary";
import { isVersionReadyForApproval } from "./review-clarifications";
import { readReviewRetestAdviceContent, readReviewRetestCompletedSteps } from "./review-retest-advice";

const BACKUP_FORMAT = "requirement-review-backup";
const BACKUP_VERSION = 1;
export const REVIEW_BACKUP_MAX_BYTES = 5 * 1024 * 1024;

function invalid(field: string): never {
  throw new Error("备份中的" + field + "缺失或格式有误。");
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

function string(value: unknown, field: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) invalid(field);
  return value;
}

function list(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) invalid(field);
  return value;
}

function uniqueIds(items: readonly { id: string }[], field: string) {
  if (new Set(items.map(({ id }) => id)).size !== items.length) {
    throw new Error("备份中的" + field + "存在重复编号。");
  }
}

function readModel(value: unknown): ReviewModel {
  const model = object(value, "历史模型");
  if (model.provider !== SupportedAIProvider.DEEPSEEK && model.provider !== SupportedAIProvider.OPENAI) {
    invalid("历史模型供应商");
  }
  const result: ReviewModel = { provider: model.provider, model: string(model.model, "历史模型名称") };
  if (model.viaRelay !== undefined) {
    if (typeof model.viaRelay !== "boolean") invalid("历史模型中转标记");
    result.viaRelay = model.viaRelay;
  }
  return result;
}

function readRequirement(value: unknown): RequirementItem {
  const item = object(value, "需求条目");
  return {
    id: string(item.id, "需求编号"),
    title: string(item.title, "需求标题"),
    rule: string(item.rule, "业务规则"),
    acceptance: string(item.acceptance, "验收条件"),
  };
}

function readQuestion(value: unknown): ReviewQuestion {
  const item = object(value, "澄清问题");
  if (typeof item.blocking !== "boolean") invalid("问题类型");
  if (item.status !== "pending" && item.status !== "answered" && item.status !== "applied") {
    invalid("问题处理状态");
  }
  const answer = string(item.answer, "用户答复", true);
  if (Boolean(answer.trim()) !== (item.status !== "pending")) invalid("用户答复或处理状态");
  return {
    id: string(item.id, "问题编号"),
    question: string(item.question, "问题内容"),
    blocking: item.blocking,
    answer,
    status: item.status,
  };
}

function readIssue(value: unknown): ReviewIssue {
  const item = object(value, "评审意见");
  if (item.severity !== "blocking" && item.severity !== "suggestion") invalid("意见级别");
  return {
    id: string(item.id, "意见编号"),
    requirementId: string(item.requirementId, "意见关联需求编号"),
    severity: item.severity,
    problem: string(item.problem, "问题描述"),
    suggestion: string(item.suggestion, "修改建议"),
  };
}

export function readReviewVersion(value: unknown): ReviewVersion {
  const version = object(value, "草稿版本");
  const draft = object(version.draft, "需求草稿");
  const requirements = list(draft.requirements, "需求条目").map(readRequirement);
  if (!requirements.length) invalid("需求条目");
  const questions = list(draft.questions, "澄清问题").map(readQuestion);
  const addressedIssues = list(version.addressedIssues, "本次处理的评审意见").map(readIssue);
  uniqueIds(requirements, "需求条目");
  uniqueIds(questions, "澄清问题");
  uniqueIds(addressedIssues, "本次处理的评审意见");
  const result: ReviewVersion = {
    draft: { summary: string(draft.summary, "用户目标"), requirements, questions },
    analyst: readModel(version.analyst),
    addressedIssues,
  };
  if (version.review !== undefined) {
    const review = object(version.review, "评审结果");
    const issues = list(review.issues, "评审意见").map(readIssue);
    uniqueIds(issues, "评审意见");
    const requirementIds = new Set(requirements.map(({ id }) => id));
    if (issues.some(({ requirementId }) => !requirementIds.has(requirementId))) invalid("意见关联需求编号");
    result.review = { reviewer: readModel(review.reviewer), issues };
  }
  return result;
}

function readAcceptanceEntry(item: Record<string, unknown>): ReviewAcceptanceEntry {
  if (!isReviewAcceptanceStatus(item.status)) invalid("验收状态");
  const result: ReviewAcceptanceEntry = {
    status: item.status,
    note: string(item.note, "验收备注", true),
  };
  const evidenceUrl = item.status === "pending" ? undefined : parseReviewAcceptanceEvidenceUrl(item.evidenceUrl);
  if (evidenceUrl) result.evidenceUrl = evidenceUrl;
  if (item.repairNote !== undefined) {
    if (item.status !== "failed") invalid("修复说明");
    result.repairNote = string(item.repairNote, "修复说明");
  }
  if (item.recordedAt !== undefined) {
    const recordedAt = string(item.recordedAt, "验收记录时间");
    if (!Number.isFinite(Date.parse(recordedAt))) invalid("验收记录时间");
    result.recordedAt = recordedAt;
  }
  if (item.retestRequestedAt !== undefined) {
    const retestRequestedAt = string(item.retestRequestedAt, "复测交接时间");
    if (item.status !== "failed" || !Number.isFinite(Date.parse(retestRequestedAt))) invalid("复测交接时间");
    result.retestRequestedAt = retestRequestedAt;
  }
  if (item.retestAdvice !== undefined) {
    if (!result.retestRequestedAt) invalid("复测建议所属交接");
    const advice = object(item.retestAdvice, "复测建议");
    result.retestAdvice = {
      model: readModel(advice.model),
      ...readReviewRetestAdviceContent(advice),
    };
    const completedSteps = readReviewRetestCompletedSteps(item.retestCompletedSteps, result.retestAdvice.steps.length);
    if (completedSteps.length) result.retestCompletedSteps = completedSteps;
  }
  return result;
}

function readRetestDraft(value: unknown): ReviewRetestDraft | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const { status, note, evidenceUrl } = value as Record<string, unknown>;
  if (!isReviewAcceptanceStatus(status) || typeof note !== "string") return;
  const evidence = status === "pending" ? undefined : parseReviewAcceptanceEvidenceUrl(evidenceUrl);
  return { status, note: note.trim(), ...(evidence && { evidenceUrl: evidence }) };
}

function readAcceptanceResult(value: unknown): ReviewAcceptanceResult {
  const item = object(value, "验收记录");
  const result: ReviewAcceptanceResult = {
    requirementId: string(item.requirementId, "验收需求编号"),
    ...readAcceptanceEntry(item),
  };
  if (result.retestRequestedAt) {
    const draft = readRetestDraft(item.retestDraft);
    if (draft) result.retestDraft = draft;
  }
  if (item.history !== undefined) {
    result.history = list(item.history, "验收历史").map((entry) =>
      readAcceptanceEntry(object(entry, "验收历史条目")));
  }
  return result;
}

function readRun(value: unknown): RequirementReview {
  const run = object(value, "需求任务");
  const result: RequirementReview = {
    id: string(run.id, "任务编号"),
    title: string(run.title, "任务标题"),
    brief: string(run.brief, "原始需求"),
    versions: list(run.versions, "草稿版本").map(readReviewVersion),
  };
  if (run.initialReviewMode !== undefined) {
    if (run.initialReviewMode !== "independent" && run.initialReviewMode !== "self-review") invalid("首轮评审方式");
    result.initialReviewMode = run.initialReviewMode;
  }
  if (run.initialReviewCancelled !== undefined) {
    if (run.initialReviewCancelled !== true || result.versions.length) invalid("首轮评审取消状态");
    result.initialReviewCancelled = true;
  }
  if (run.archived !== undefined) {
    if (typeof run.archived !== "boolean") invalid("任务归档状态");
    result.archived = run.archived;
  }
  const latest = result.versions[result.versions.length - 1];
  if (run.approvedAt !== undefined) {
    const approvedAt = string(run.approvedAt, "确认时间");
    if (!Number.isFinite(Date.parse(approvedAt))) invalid("确认时间");
    if (!isVersionReadyForApproval(latest)) {
      throw new Error("备份包含不满足交付条件的确认记录。");
    }
    result.approvedAt = approvedAt;
  }
  if (run.acceptanceResults !== undefined) {
    const results = list(run.acceptanceResults, "验收记录").map(readAcceptanceResult);
    if (results.length && !result.approvedAt) invalid("验收记录所属确认版本");
    const requirementIds = new Set(latest?.draft.requirements.map(({ id }) => id));
    uniqueIds(results.map(({ requirementId }) => ({ id: requirementId })), "验收记录");
    if (results.some(({ requirementId }) => !requirementIds.has(requirementId))) invalid("验收需求编号");
    result.acceptanceResults = results;
  }
  if (run.acceptancePlan !== undefined) {
    if (!result.approvedAt) invalid("验收用例所属确认版本");
    const plan = object(run.acceptancePlan, "验收用例计划");
    result.acceptancePlan = {
      model: readModel(plan.model),
      cases: readReviewAcceptanceCases(plan.cases, latest.draft.requirements),
    };
  }
  if (run.acceptanceCompletedAt !== undefined) {
    const completedAt = string(run.acceptanceCompletedAt, "验收完成时间");
    if (!Number.isFinite(Date.parse(completedAt))) invalid("验收完成时间");
    if (!allReviewAcceptanceItemsPassed(getReviewAcceptanceItems(result))) {
      throw new Error("备份包含不满足验收完成条件的记录。");
    }
    result.acceptanceCompletedAt = completedAt;
  }
  if (result.acceptanceCompletedAt && run.acceptanceSummary !== undefined) {
    try {
      const summary = object(run.acceptanceSummary, "验收交付摘要");
      const text = parseReviewAcceptanceSummaryText(summary.text);
      if (text) result.acceptanceSummary = { model: readModel(summary.model), text };
    } catch {
      // Keep the completed task if its optional summary metadata is malformed.
    }
  }
  return result;
}

function readWorkspace(value: unknown): ReviewWorkspace {
  const workspace = object(value, "任务工作区");
  const runs = list(workspace.runs, "任务列表").map(readRun);
  uniqueIds(runs, "任务");
  const activeRunId = workspace.activeRunId === null ? null : string(workspace.activeRunId, "当前任务编号");
  if (activeRunId !== null && !runs.some(({ id }) => id === activeRunId)) invalid("当前任务编号");
  return { activeRunId, runs };
}

function checkSize(text: string) {
  if (text.length > REVIEW_BACKUP_MAX_BYTES || new Blob([text]).size > REVIEW_BACKUP_MAX_BYTES) {
    throw new Error("任务备份不能超过 5 MB。");
  }
}

export function serializeReviewBackup(workspace: ReviewWorkspace): string {
  const text = JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    workspace: readWorkspace(workspace),
  }, null, 2);
  checkSize(text);
  return text;
}

export function parseReviewBackup(text: string): ReviewWorkspace {
  checkSize(text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("任务备份不是有效的 JSON 文件。");
  }
  const envelope = object(parsed, "文件");
  if (envelope.format !== BACKUP_FORMAT) throw new Error("请选择需求评审台的任务备份文件。");
  if (envelope.version !== BACKUP_VERSION) throw new Error("当前版本无法读取此任务备份格式。");
  return readWorkspace(envelope.workspace);
}

export function mergeReviewBackup(current: ReviewWorkspace, backup: ReviewWorkspace): {
  workspace: ReviewWorkspace;
  added: number;
  skipped: number;
} {
  const existingIds = new Set(current.runs.map(({ id }) => id));
  const newRuns = backup.runs.filter(({ id }) => !existingIds.has(id));
  const added = newRuns.length;
  const skipped = backup.runs.length - added;
  if (!added) return { workspace: current, added, skipped };

  return {
    workspace: {
      activeRunId: current.runs.length ? current.activeRunId : backup.activeRunId ?? newRuns[0].id,
      runs: [...current.runs, ...newRuns],
    },
    added,
    skipped,
  };
}
