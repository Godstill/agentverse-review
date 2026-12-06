import { SupportedAIProvider } from "@/common/types/ai";

export type ReviewProvider = SupportedAIProvider.DEEPSEEK | SupportedAIProvider.OPENAI;
export type ReviewRole = "analyst" | "reviewer";
export type InitialReviewMode = "independent" | "self-review";

export const REVIEW_PROVIDERS = {
  [SupportedAIProvider.DEEPSEEK]: { label: "DeepSeek", model: "deepseek-flash" },
  [SupportedAIProvider.OPENAI]: { label: "OpenAI", model: "gpt-4o-mini" },
} satisfies Record<ReviewProvider, { label: string; model: string }>;

export interface ReviewModel {
  provider: ReviewProvider;
  model: string;
  viaRelay?: boolean;
}

export function getReviewModelLabel(model: ReviewModel) {
  return model.viaRelay ? "GPT 中转站" : REVIEW_PROVIDERS[model.provider].label;
}

export interface RequirementItem {
  id: string;
  title: string;
  rule: string;
  acceptance: string;
}

export interface ReviewQuestion {
  id: string;
  question: string;
  blocking: boolean;
  answer: string;
  status: "pending" | "answered" | "applied";
}

export const REVIEW_QUESTION_STATUS_LABELS: Record<ReviewQuestion["status"], string> = {
  pending: "待回答",
  answered: "已保存 · 待应用",
  applied: "已纳入草稿",
};

export function getReviewQuestionTypeLabel(blocking: boolean): string {
  return blocking ? "关键问题" : "补充问题";
}

export interface RequirementDraft {
  summary: string;
  requirements: RequirementItem[];
  questions: ReviewQuestion[];
}

export interface ReviewIssue {
  id: string;
  requirementId: string;
  severity: "blocking" | "suggestion";
  problem: string;
  suggestion: string;
}

export interface ReviewVersion {
  draft: RequirementDraft;
  analyst: ReviewModel;
  addressedIssues: ReviewIssue[];
  review?: { reviewer: ReviewModel; issues: ReviewIssue[] };
}

export interface RequirementReview {
  id: string;
  title: string;
  brief: string;
  versions: ReviewVersion[];
  initialReviewMode?: InitialReviewMode;
  initialReviewJobId?: string;
  initialReviewCancelled?: true;
  initialReviewSubmissionKey?: string;
  approvedAt?: string;
  archived?: boolean;
  acceptanceResults?: ReviewAcceptanceResult[];
  acceptancePlan?: ReviewAcceptancePlan;
  acceptanceCompletedAt?: string;
  acceptanceSummary?: ReviewAcceptanceSummary;
}

export interface ReviewAcceptanceCase {
  requirementId: string;
  scenario: string;
  steps: string[];
  expected: string;
}

export interface ReviewAcceptancePlan {
  model: ReviewModel;
  cases: ReviewAcceptanceCase[];
}

export interface ReviewAcceptanceSummary {
  model: ReviewModel;
  text: string;
}

export const REVIEW_ACCEPTANCE_SUMMARY_BATCH_STATUS_LABELS = {
  queued: "未开始",
  running: "正在生成",
  saved: "已保存",
  skipped: "已跳过",
  failed: "生成失败",
} as const;

export interface ReviewAcceptanceSummaryBatchItem {
  taskId: string;
  title: string;
  status: keyof typeof REVIEW_ACCEPTANCE_SUMMARY_BATCH_STATUS_LABELS;
}

export interface ReviewAcceptanceBriefPreview {
  tasks: readonly { id: string; title: string }[];
  buildMarkdown(selectedIds: ReadonlySet<string>, includeEvidence?: boolean): string | null;
}

export interface ReviewRetestAdvice {
  model: ReviewModel;
  steps: string[];
  expected: string;
}

export type ReviewAcceptanceStatus = "pending" | "passed" | "failed";

export interface ReviewRetestDraft {
  status: ReviewAcceptanceStatus;
  note: string;
  evidenceUrl?: string;
}

export const REVIEW_ACCEPTANCE_STATUS_LABELS: Record<ReviewAcceptanceStatus, string> = {
  pending: "待验收",
  passed: "通过",
  failed: "未通过",
};

export interface ReviewAcceptanceEntry {
  status: ReviewAcceptanceStatus;
  note: string;
  recordedAt?: string;
  evidenceUrl?: string;
  repairNote?: string;
  retestRequestedAt?: string;
  retestAdvice?: ReviewRetestAdvice;
  retestCompletedSteps?: number[];
}

export interface ReviewAcceptanceResult extends ReviewAcceptanceEntry {
  requirementId: string;
  retestDraft?: ReviewRetestDraft;
  history?: ReviewAcceptanceEntry[];
}

export interface ReviewAcceptanceItem extends ReviewAcceptanceResult {
  title: string;
  criterion: string;
}

export interface ReviewWorkspace {
  activeRunId: string | null;
  runs: RequirementReview[];
}

export const REVIEW_TASK_ACCEPTANCE_LABELS = {
  pending: "待验收",
  repair: "待修复",
  retest: "待复测",
  ready: "待确认验收",
  completed: "验收完成",
} as const;

export const REVIEW_TASK_SUMMARY_FILTER_LABELS = {
  "summary-missing": "验收完成 · 待生成摘要",
  "summary-ready": "验收完成 · 已有摘要",
} as const;

export type ReviewTaskAcceptanceStage = keyof typeof REVIEW_TASK_ACCEPTANCE_LABELS;
export type ReviewTaskAcceptanceFilter = "all" | ReviewTaskAcceptanceStage | keyof typeof REVIEW_TASK_SUMMARY_FILTER_LABELS;

export interface ReviewTaskSummary {
  id: string;
  title: string;
  versionCount: number;
  status: string;
  acceptanceStage?: ReviewTaskAcceptanceStage;
  hasAcceptanceSummary?: boolean;
}

export interface ReviewAcceptanceQueueItem {
  taskId: string;
  taskTitle: string;
  requirementId: string;
  requirementTitle: string;
  queuedAt?: string;
  retestProgress?: { completed: number; total: number };
  retestDraftStatus?: ReviewAcceptanceStatus;
}

export const REVIEW_RETEST_QUEUE_FILTER_LABELS = {
  all: "全部条目",
  "needs-advice": "待生成建议",
  incomplete: "步骤待完成",
  complete: "步骤已完成",
  drafts: "已有复测草稿",
} as const;

export type ReviewRetestQueueFilter = keyof typeof REVIEW_RETEST_QUEUE_FILTER_LABELS;

export const REVIEW_ROLES = {
  analyst: "分析 Agent",
  reviewer: "评审 Agent",
} satisfies Record<ReviewRole, string>;

export const DEFAULT_REVIEW_MODELS: Record<ReviewRole, ReviewModel> = {
  analyst: {
    provider: SupportedAIProvider.DEEPSEEK,
    model: REVIEW_PROVIDERS.deepseek.model,
  },
  reviewer: {
    provider: SupportedAIProvider.OPENAI,
    model: REVIEW_PROVIDERS.openai.model,
  },
};
