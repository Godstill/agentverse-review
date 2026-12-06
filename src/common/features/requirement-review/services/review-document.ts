import {
  getReviewModelLabel,
  REVIEW_ACCEPTANCE_STATUS_LABELS,
  REVIEW_ACCEPTANCE_SUMMARY_BATCH_STATUS_LABELS,
  REVIEW_PROVIDERS,
  REVIEW_RETEST_QUEUE_FILTER_LABELS,
  type RequirementReview,
  type ReviewAcceptanceBriefPreview,
  type ReviewAcceptanceEntry,
  type ReviewAcceptanceSummary,
  type ReviewAcceptanceSummaryBatchItem,
  type ReviewIssue,
  type ReviewRetestAdvice,
  type ReviewRetestQueueFilter,
} from "../types";
import {
  getCompletedReviewAcceptance,
  getReviewAcceptanceItems,
  parseReviewAcceptanceEvidenceUrl,
} from "./review-acceptance";
import { countReviewAcceptanceSummaryBatchItems, parseReviewAcceptanceSummaryText } from "./review-acceptance-summary";
import { isVersionReadyForApproval } from "./review-clarifications";
import { readReviewRetestCompletedSteps } from "./review-retest-advice";
import { compareReviewVersions } from "./review-version-diff";
import { filterReviewRetestQueue, getReviewAcceptanceQueues } from "./review-workspace";
import { downloadReviewFile } from "./download-review-file";

const CHANGE_LABELS = { added: "新增", removed: "删除", changed: "修改" };

function acceptanceEvidenceLink(value: unknown): string | undefined {
  const href = parseReviewAcceptanceEvidenceUrl(value);
  return href ? "[证据链接](<" + href.replace(/&/g, "&amp;") + ">)" : undefined;
}

function formatRetestHandoffTime(timestamp: string): string {
  return "复测交接时间 · " + markdownTextLines(timestamp).join(" ");
}

function acceptanceLines(
  label: string,
  { status, note, evidenceUrl, repairNote, recordedAt, retestRequestedAt, retestAdvice, retestCompletedSteps }: ReviewAcceptanceEntry,
  indent = "",
) {
  const evidence = status === "passed" || status === "failed" ? acceptanceEvidenceLink(evidenceUrl) : undefined;
  const handoff = status === "failed" && retestRequestedAt ? " · " + formatRetestHandoffTime(retestRequestedAt) : "";
  return [
    indent + "- " + label + " · " + REVIEW_ACCEPTANCE_STATUS_LABELS[status] +
      (recordedAt ? " · " + recordedAt : "") + handoff,
    ...(note ? ["", ...("备注：" + note).split(/\r\n|\r|\n/).map((line) => indent + "  > " + line), ""] : []),
    ...(evidence ? [...(note ? [] : [""]), indent + "  " + evidence, ""] : []),
    ...(status === "failed" && repairNote ? [
      ...(note || evidence ? [] : [""]),
      ...quotedMarkdownText("修复说明 · " + repairNote).map((line) => indent + "  " + line),
      "",
    ] : []),
    ...(handoff && retestAdvice ? [
      ...(note || repairNote || evidence ? [] : [""]),
      ...retestAdviceLines(retestAdvice, retestCompletedSteps).map((line) => line ? indent + "  " + line : ""),
    ] : []),
  ];
}

export function buildReviewMarkdown(run: RequirementReview): string | null {
  const version = run.versions[run.versions.length - 1];
  if (!run.approvedAt || !version?.review || !isVersionReadyForApproval(version)) return null;

  const selfReviewedFirstVersion = run.initialReviewMode === "self-review";
  const formatIssue = (issue: ReviewIssue) =>
    "- " + issue.requirementId + " · " + issue.problem + "。建议：" + issue.suggestion;
  const confirmedFacts = version.draft.questions.filter((question) => question.status === "applied");
  const pendingQuestions = version.draft.questions.filter((question) => question.status === "pending");
  const acceptanceItems = getReviewAcceptanceItems(run);
  const completed = getCompletedReviewAcceptance(run, acceptanceItems);
  const summary = completed ? acceptanceSummaryLines(run.acceptanceSummary) : [];
  const versionChanges = run.versions.slice(1).flatMap((entry, index) => {
    const { summary, requirements, questions } = compareReviewVersions(run.versions[index], entry);
    const changes = [...requirements, ...questions].map(({ id, kind, fields }) =>
      "- " + CHANGE_LABELS[kind] + " " + id + "（" + fields.map(({ label }) => label).join("、") + "）"
    );
    if (summary) changes.unshift("- 修改" + summary.label);
    if (!changes.length) return [];
    return ["### v" + (index + 1) + " → v" + (index + 2), "", ...changes, ""];
  });

  return [
    "# " + run.title,
    "",
    "已确认版本：v" + run.versions.length,
    "确认时间：" + run.approvedAt,
    ...(selfReviewedFirstVersion ? ["首轮评审方式：单次自审"] : []),
    "",
    "## 用户目标",
    "",
    version.draft.summary,
    "",
    "## 需求与验收条件",
    ...version.draft.requirements.flatMap((item) => [
      "",
      "### " + item.id + " " + item.title,
      "",
      "- 业务规则：" + item.rule,
      "- 验收条件：" + item.acceptance,
    ]),
    "",
    "## 已确认事实",
    "",
    ...(confirmedFacts.length ? confirmedFacts.flatMap((question) => [
      "### " + question.id + " " + question.question,
      "",
      "- 用户确认：" + question.answer,
      "",
    ]) : ["无。"]),
    "",
    "## 待确认问题",
    "",
    ...(pendingQuestions.length ? pendingQuestions.map((question) =>
      "- " + question.id + " · 补充：" + question.question
    ) : ["无。"]),
    "",
    selfReviewedFirstVersion && run.versions.length === 1 ? "## 自审结论" : "## 评审结论",
    "",
    ...(version.review.issues.length ? version.review.issues.map(formatIssue) : ["本版未发现需要调整的条目。"]),
    "",
    ...run.versions.flatMap((entry, index) => entry.addressedIssues.length ? [
      "### v" + (index + 1) + " 处理的意见",
      "",
      ...entry.addressedIssues.map(formatIssue),
      "",
    ] : []),
    ...(versionChanges.length ? ["## 版本变更记录", "", ...versionChanges] : []),
    ...(run.acceptancePlan ? [
      "## 验收用例",
      "",
      ...run.acceptancePlan.cases.flatMap(({ requirementId, scenario, steps, expected }) => [
        "### " + requirementId + " " + scenario,
        "",
        "操作步骤",
        "",
        ...steps.map((step, index) => (index + 1) + ". " + step),
        "",
        "预期结果 · " + expected,
        "",
      ]),
    ] : []),
    ...(completed ? [
      "## 验收结论",
      "",
      "验收完成时间 · " + completed.completedAt,
      "",
    ] : []),
    ...(summary.length ? ["## 验收交付摘要", "", ...summary] : []),
    "## 验收记录",
    "",
    ...acceptanceItems.flatMap((item) => [
      ...acceptanceLines(item.requirementId, item),
      ...(item.history ?? []).slice().reverse().flatMap((entry) => acceptanceLines("复测前记录", entry, "  ")),
    ]),
  ].join("\n");
}

function markdownTextLines(value: string): string[] {
  return value.split(/\r\n|\r|\n/).map((line) => line.replace(/[\\`*_[\]<>#&]/g, "\\$&"));
}

function literalMarkdownTextLines(value: string): string[] {
  // CommonMark escapes ASCII punctuation, including list markers on continuation lines.
  return value.split(/\r\n|\r|\n/).map((line) => line.replace(/[!-/:-@[-`{-~]/g, "\\$&"));
}

function quotedMarkdownText(value: string): string[] {
  return markdownTextLines(value).map((line) => line ? "> " + line : ">");
}

function acceptanceSummaryLines(summary?: ReviewAcceptanceSummary): string[] {
  const text = parseReviewAcceptanceSummaryText(summary?.text);
  const model = summary?.model;
  if (!text || typeof model?.model !== "string" || !model.model.trim() ||
      typeof model.provider !== "string" || !Object.prototype.hasOwnProperty.call(REVIEW_PROVIDERS, model.provider) ||
      (model.viaRelay !== undefined && typeof model.viaRelay !== "boolean")) return [];

  return [
    "模型 · " + markdownTextLines(getReviewModelLabel(model) + " · " + model.model).join(" "),
    "",
    ...quotedMarkdownText(text),
    "",
  ];
}

function retestAdviceLines(
  { model, steps, expected }: ReviewRetestAdvice,
  completed?: readonly number[],
  forceChecklist = false,
): string[] {
  const completedSteps = new Set(readReviewRetestCompletedSteps(completed, steps.length));
  return [
    "**复测建议**",
    "",
    "模型 · " + markdownTextLines(getReviewModelLabel(model) + " · " + model.model).join(" "),
    "",
    ...steps.flatMap((step, index) => {
      const marker = (index + 1) + ". ";
      const checked = forceChecklist || completedSteps.size ? (completedSteps.has(index) ? "[x] " : "[ ] ") : "";
      const [first, ...remaining] = literalMarkdownTextLines(step);
      return [marker + checked + first, ...remaining.map((line) => " ".repeat(marker.length) + line)];
    }),
    "",
    "**预期结果**",
    "",
    ...literalMarkdownTextLines(expected).map((line) => line ? "> " + line : ">"),
    "",
  ];
}

function buildAcceptanceIssueSections(run: RequirementReview, heading: "##" | "###"): string[] {
  const failedItems = getReviewAcceptanceItems(run).filter(({ status }) => status === "failed");
  if (!failedItems.length) return [];

  const casesByRequirement = new Map(run.acceptancePlan?.cases.map((item) => [item.requirementId, item]));
  return failedItems.flatMap(({
    requirementId, title, criterion, note, evidenceUrl, repairNote, recordedAt, retestRequestedAt, retestAdvice, retestCompletedSteps,
  }) => {
    const reference = casesByRequirement.get(requirementId);
    const evidence = acceptanceEvidenceLink(evidenceUrl);
    return [
      heading + " " + markdownTextLines(requirementId + " " + title).join(" "),
      "",
      "**验收条件**",
      "",
      ...quotedMarkdownText(criterion),
      "",
      "**实际结果**",
      "",
      ...quotedMarkdownText(note.trim() || "未填写验收备注。"),
      "",
      ...(evidence ? [evidence, ""] : []),
      ...(repairNote ? ["**修复说明**", "", ...quotedMarkdownText(repairNote), ""] : []),
      ...(recordedAt ? ["记录时间 · " + markdownTextLines(recordedAt).join(" "), ""] : []),
      ...(retestRequestedAt ? [formatRetestHandoffTime(retestRequestedAt), ""] : []),
      ...(retestRequestedAt && retestAdvice ? retestAdviceLines(retestAdvice, retestCompletedSteps) : []),
      heading + "# 参考验收用例",
      "",
      ...(reference ? [
        "**场景**",
        "",
        ...quotedMarkdownText(reference.scenario),
        "",
        "**操作步骤**",
        "",
        ...reference.steps.flatMap((step, index) => {
          const marker = (index + 1) + ". ";
          const [first, ...remaining] = markdownTextLines(step);
          return [marker + first, ...remaining.map((line) => " ".repeat(marker.length) + line)];
        }),
        "",
        "**预期结果**",
        "",
        ...quotedMarkdownText(reference.expected),
      ] : ["暂无参考验收用例。"]),
      "",
    ];
  });
}

export function buildReviewAcceptanceIssuesMarkdown(run: RequirementReview): string | null {
  const sections = buildAcceptanceIssueSections(run, "##");
  if (!sections.length) return null;

  return [
    "# " + markdownTextLines(run.title).join(" ") + " · 验收问题清单",
    "",
    "已确认版本 · v" + run.versions.length,
    "",
    ...sections,
  ].join("\n");
}

export function buildWorkspaceAcceptanceIssuesMarkdown(runs: readonly RequirementReview[]): string | null {
  const taskSections = runs.flatMap((run) => {
    const issues = buildAcceptanceIssueSections(run, "###");
    if (!issues.length) return [];

    return [
      "## " + markdownTextLines(run.title).join(" "),
      "",
      "任务编号 · " + markdownTextLines(run.id).join(" "),
      "",
      "已确认版本 · v" + run.versions.length,
      "",
      ...issues,
    ];
  });
  if (!taskSections.length) return null;

  return ["# 跨任务验收问题清单", "", ...taskSections].join("\n");
}

function getAcceptanceBriefSections(runs: readonly RequirementReview[]) {
  return runs.flatMap((run) => {
    const completed = getCompletedReviewAcceptance(run);
    if (!completed) return [];
    const summary = acceptanceSummaryLines(run.acceptanceSummary);

    const lines = [
      "## " + markdownTextLines(run.title).join(" "),
      "",
      "任务编号 · " + markdownTextLines(run.id).join(" "),
      "",
      "已确认版本 · v" + run.versions.length,
      "",
      "验收完成时间 · " + markdownTextLines(completed.completedAt).join(" "),
      "",
      "验收通过 · " + completed.items.length + " 项",
      "",
      "### 验收交付摘要",
      "",
      ...(summary.length ? summary : ["尚未生成交付摘要。", ""]),
    ];
    const evidenceLines = completed.items.flatMap(({ requirementId, title, evidenceUrl }) => {
      const link = acceptanceEvidenceLink(evidenceUrl);
      return link ? ["- " + markdownTextLines(requirementId + " " + title).join(" ") + " · " + link] : [];
    });
    return [{ id: run.id, title: run.title, lines, evidenceLines }];
  });
}

function joinAcceptanceBriefSections(
  sections: readonly { lines: readonly string[]; evidenceLines: readonly string[] }[],
  includeEvidence = false,
): string | null {
  if (!sections.length) return null;
  return ["# 验收交付简报", "", ...sections.flatMap(({ lines, evidenceLines }) => includeEvidence
    ? [...lines, "### 验收证据链接", "", ...(evidenceLines.length ? evidenceLines : ["暂无证据链接。"]), ""]
    : lines)].join("\n");
}

export function buildWorkspaceAcceptanceBriefMarkdown(runs: readonly RequirementReview[]): string | null {
  return joinAcceptanceBriefSections(getAcceptanceBriefSections(runs));
}

export function createWorkspaceAcceptanceBriefPreview(runs: readonly RequirementReview[]): ReviewAcceptanceBriefPreview | null {
  const sections = getAcceptanceBriefSections(runs);
  if (!sections.length) return null;
  return {
    tasks: sections.map(({ id, title }) => ({ id, title })),
    buildMarkdown: (selectedIds, includeEvidence) =>
      joinAcceptanceBriefSections(sections.filter(({ id }) => selectedIds.has(id)), includeEvidence),
  };
}

export function buildAcceptanceSummaryBatchReportMarkdown(items: readonly ReviewAcceptanceSummaryBatchItem[]): string | null {
  if (!items.length) return null;
  const counts = countReviewAcceptanceSummaryBatchItems(items);
  if (counts.running) return null;

  const labels = REVIEW_ACCEPTANCE_SUMMARY_BATCH_STATUS_LABELS;
  const totals = (["saved", "skipped", "failed", "queued"] as const)
    .map((status) => `${labels[status]} ${counts[status]} 项`);
  return [
    "# 批量验收摘要任务明细",
    "",
    [`共 ${items.length} 项`, ...totals].join(" · "),
    "",
    "## 任务结果",
    "",
    ...items.map(({ title, taskId, status }) =>
      `- ${literalMarkdownTextLines(title).join(" ")} · 任务编号 ${literalMarkdownTextLines(taskId).join(" ")} · ${labels[status]}`),
    "",
  ].join("\n");
}

export function buildWorkspaceRetestExecutionMarkdown(
  runs: readonly RequirementReview[],
  filter: ReviewRetestQueueFilter,
): string | null {
  const { retestQueue } = getReviewAcceptanceQueues(runs);
  const visible = filterReviewRetestQueue(retestQueue, filter);
  if (!visible.length) return null;

  const taskIds = new Set(visible.map(({ taskId }) => taskId));
  const itemsByTask = new Map(runs.filter(({ id }) => taskIds.has(id)).map((run) => [
    run.id,
    new Map(getReviewAcceptanceItems(run).map((item) => [item.requirementId, item])),
  ]));
  const sections = visible.flatMap(({ taskId, taskTitle, requirementId, requirementTitle, queuedAt, retestProgress }) => {
    const item = itemsByTask.get(taskId)?.get(requirementId);
    if (!item || !queuedAt) return [];
    return [
      "## " + markdownTextLines(`${taskTitle} · ${requirementId} ${requirementTitle}`).join(" "),
      "",
      "任务编号 · " + markdownTextLines(taskId).join(" "),
      "",
      formatRetestHandoffTime(queuedAt),
      "",
      "**验收条件**",
      "",
      ...quotedMarkdownText(item.criterion),
      "",
      ...(item.repairNote ? ["**修复说明**", "", ...quotedMarkdownText(item.repairNote), ""] : []),
      ...(item.retestAdvice && retestProgress ? [
        `已完成 ${retestProgress.completed}/${retestProgress.total} 步`,
        "",
        ...retestAdviceLines(item.retestAdvice, item.retestCompletedSteps, true),
      ] : ["尚未生成复测建议。", ""]),
    ];
  });
  if (!sections.length) return null;

  return ["# 复测执行单", "", `筛选 · ${REVIEW_RETEST_QUEUE_FILTER_LABELS[filter]} · ${visible.length} 项`, "", ...sections].join("\n");
}

function downloadReviewMarkdown(markdown: string, title: string, suffix: string): void {
  const fileName = title.replace(/[\\/:*?"<>|]/g, "-").slice(0, 80) + suffix;
  downloadReviewFile(markdown, fileName, "text/markdown;charset=utf-8");
}

export function exportApprovedReview(run: RequirementReview): void {
  const markdown = buildReviewMarkdown(run);
  if (markdown === null) return;

  downloadReviewMarkdown(markdown, run.title, "-需求评审.md");
}

export function exportReviewAcceptanceIssues(run: RequirementReview): void {
  const markdown = buildReviewAcceptanceIssuesMarkdown(run);
  if (markdown === null) return;

  downloadReviewMarkdown(markdown, run.title, "-验收问题清单.md");
}

export function exportWorkspaceAcceptanceIssues(runs: readonly RequirementReview[]): void {
  const markdown = buildWorkspaceAcceptanceIssuesMarkdown(runs);
  if (markdown === null) return;

  downloadReviewMarkdown(markdown, "跨任务验收问题清单", ".md");
}

export function exportWorkspaceAcceptanceBrief(runs: readonly RequirementReview[]): void {
  const markdown = buildWorkspaceAcceptanceBriefMarkdown(runs);
  if (markdown === null) return;

  downloadAcceptanceBriefMarkdown(markdown);
}

export function downloadAcceptanceBriefMarkdown(markdown: string): void {
  downloadReviewMarkdown(markdown, "验收交付简报", ".md");
}

export function exportAcceptanceSummaryBatchReport(items: readonly ReviewAcceptanceSummaryBatchItem[]): void {
  const markdown = buildAcceptanceSummaryBatchReportMarkdown(items);
  if (markdown === null) return;

  downloadReviewMarkdown(markdown, "批量验收摘要任务明细", ".md");
}

export function exportWorkspaceRetestExecution(runs: readonly RequirementReview[], filter: ReviewRetestQueueFilter): void {
  const markdown = buildWorkspaceRetestExecutionMarkdown(runs, filter);
  if (markdown === null) return;

  downloadReviewMarkdown(markdown, "复测执行单", ".md");
}
