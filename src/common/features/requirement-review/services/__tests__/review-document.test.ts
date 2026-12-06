import { SupportedAIProvider } from "@/common/types/ai";
import type { RequirementDraft, RequirementReview, ReviewAcceptanceSummaryBatchItem, ReviewModel, ReviewVersion } from "../../types";
import * as reviewFile from "../download-review-file";
import {
  buildAcceptanceSummaryBatchReportMarkdown,
  buildReviewAcceptanceIssuesMarkdown,
  buildReviewMarkdown,
  buildWorkspaceAcceptanceBriefMarkdown,
  buildWorkspaceAcceptanceIssuesMarkdown,
  buildWorkspaceRetestExecutionMarkdown,
  createWorkspaceAcceptanceBriefPreview,
  exportAcceptanceSummaryBatchReport,
  exportApprovedReview,
  exportReviewAcceptanceIssues,
  exportWorkspaceAcceptanceBrief,
  exportWorkspaceAcceptanceIssues,
  exportWorkspaceRetestExecution,
} from "../review-document";

function reviewWithQuestions(questions: RequirementDraft["questions"]): RequirementReview {
  const model: ReviewModel = { provider: SupportedAIProvider.OPENAI, model: "test-model" };
  return {
    id: "review-1",
    title: "座位预约",
    brief: "支持学生预约座位。",
    approvedAt: "2026-11-18T00:00:00.000Z",
    versions: [{
      analyst: model,
      addressedIssues: [],
      draft: {
        summary: "让学生预约座位。",
        requirements: [{ id: "R1", title: "预约", rule: "预约开放时段。", acceptance: "开放时段可预约。" }],
        questions,
      },
      review: { reviewer: model, issues: [] },
    }],
  };
}

test("exports applied user facts, optional pending questions and revision history", () => {
  const run = reviewWithQuestions([
    { id: "Q1", question: "何时开放？", blocking: true, answer: "每天 08:00 至 22:00。", status: "applied" },
    { id: "Q2", question: "是否需要导出统计？", blocking: false, answer: "", status: "pending" },
  ]);
  run.versions[0].addressedIssues = [{
    id: "I1", requirementId: "R1", severity: "blocking", problem: "开放时间不明确", suggestion: "补充开放时间",
  }];

  const markdown = buildReviewMarkdown(run);

  expect(markdown).toContain("已确认版本：v1");
  expect(markdown).toContain("## 已确认事实\n\n### Q1 何时开放？\n\n- 用户确认：每天 08:00 至 22:00。");
  expect(markdown).toContain("## 待确认问题\n\n- Q2 · 补充：是否需要导出统计？");
  expect(markdown).toContain("### R1 预约");
  expect(markdown).toContain("### v1 处理的意见");
  expect(markdown).toContain("本版未发现需要调整的条目。");
  expect(markdown).not.toContain("## 版本变更记录");
  expect(markdown).not.toContain("## 验收用例");
});

test("identifies initial self-review while labeling the confirmed version's conclusion", () => {
  const run: RequirementReview = { ...reviewWithQuestions([]), initialReviewMode: "self-review" };
  const firstVersion = run.versions[0];

  const firstMarkdown = buildReviewMarkdown(run);
  expect(firstMarkdown).toContain("首轮评审方式：单次自审");
  expect(firstMarkdown).toContain("## 自审结论");

  const revisedMarkdown = buildReviewMarkdown({ ...run, versions: [firstVersion, { ...firstVersion }] });
  expect(revisedMarkdown).toContain("首轮评审方式：单次自审");
  expect(revisedMarkdown).toContain("## 评审结论");
  expect(revisedMarkdown).not.toContain("## 自审结论");

  expect(buildReviewMarkdown({ ...run, initialReviewMode: "independent" })).toBe(buildReviewMarkdown(reviewWithQuestions([])));
});

test("exports planned acceptance steps separately from recorded results", () => {
  const run = reviewWithQuestions([]);
  const acceptancePlan = {
    model: run.versions[0].analyst,
    cases: [{
      requirementId: "R1",
      scenario: "在开放时段预约座位",
      steps: ["选择开放时段", "提交预约"],
      expected: "预约创建成功",
    }],
  };
  run.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "预约时段实际为空。" }];

  const markdown = buildReviewMarkdown({ ...run, acceptancePlan });

  expect(markdown).toContain([
    "## 验收用例",
    "",
    "### R1 在开放时段预约座位",
    "",
    "操作步骤",
    "",
    "1. 选择开放时段",
    "2. 提交预约",
    "",
    "预期结果 · 预约创建成功",
    "",
    "## 验收记录",
    "",
    "- R1 · 未通过",
  ].join("\n"));
  expect(markdown).toContain("  > 备注：预约时段实际为空。");
});

test("distinguishes passed, failed, and untested requirements and preserves acceptance notes", () => {
  const run = reviewWithQuestions([]);
  run.versions[0].draft.requirements.push(
    { id: "R2", title: "取消预约", rule: "提前取消。", acceptance: "取消后释放座位。" },
    { id: "R3", title: "查看预约", rule: "展示预约信息。", acceptance: "列表显示预约时间。" },
  );
  run.acceptanceResults = [
    { requirementId: "R1", status: "passed", note: "已检查开放时段。" },
    { requirementId: "R2", status: "failed", note: "取消后座位未释放。\n已记录复现步骤。" },
  ];

  const markdown = buildReviewMarkdown(run);

  expect(markdown).toContain("## 验收记录\n\n- R1 · 通过");
  expect(markdown).toContain("  > 备注：已检查开放时段。");
  expect(markdown).toContain("- R2 · 未通过\n\n  > 备注：取消后座位未释放。\n  > 已记录复现步骤。");
  expect(markdown).toContain("- R3 · 待验收");
  expect(markdown).toContain("已确认版本：v1");
});

test("exports the manual completion time before the results once every requirement has passed", () => {
  const run = reviewWithQuestions([]);
  run.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "已检查开放时段。" }];
  expect(buildReviewMarkdown(run)).not.toContain("## 验收结论");

  const completed = { ...run, acceptanceCompletedAt: "2026-11-27T08:00:00.000Z" };
  expect(buildReviewMarkdown(completed)).toContain([
    "## 验收结论",
    "",
    "验收完成时间 · 2026-11-27T08:00:00.000Z",
    "",
    "## 验收记录",
    "",
    "- R1 · 通过",
  ].join("\n"));
  expect(buildReviewMarkdown({ ...completed, acceptanceResults: undefined })).not.toContain("## 验收结论");
  expect(buildReviewMarkdown({ ...completed, acceptanceCompletedAt: "invalid" })).not.toContain("## 验收结论");
});

test("quotes the delivery summary only in a completed all-passed review export", () => {
  const run = reviewWithQuestions([]);
  run.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "已核对开放时段。" }];
  run.acceptanceSummary = {
    model: { provider: SupportedAIProvider.OPENAI, model: "summary-model", viaRelay: true },
    text: "  已完成预约验收。\n\n## 文本标题 <img src=test>  ",
  };
  expect(buildReviewMarkdown(run)).not.toContain("## 验收交付摘要");

  const completed = { ...run, acceptanceCompletedAt: "2026-11-27T08:00:00.000Z" };
  expect(buildReviewMarkdown(completed)).toContain([
    "## 验收交付摘要",
    "",
    "模型 · GPT 中转站 · summary-model",
    "",
    "> 已完成预约验收。",
    ">",
    "> \\#\\# 文本标题 \\<img src=test\\>",
    "",
    "## 验收记录",
  ].join("\n"));
  const failed = {
    ...completed,
    acceptanceResults: [{ requirementId: "R1", status: "failed" as const, note: "已发现验收问题。" }],
  };
  expect(buildReviewMarkdown(failed)).not.toContain("## 验收交付摘要");
  expect(buildReviewAcceptanceIssuesMarkdown(failed)).not.toContain("已完成预约验收。");
  expect(buildWorkspaceAcceptanceIssuesMarkdown([failed])).not.toContain("已完成预约验收。");
});

test("exports previous acceptance results under the correct requirement with their original notes", () => {
  const run = reviewWithQuestions([]);
  run.acceptanceResults = [{
    requirementId: "R1",
    status: "passed",
    note: "修正后可预约。",
    recordedAt: "2026-11-27T00:00:00.000Z",
    history: [{ status: "failed", note: "页面无可预约时段。\n已复现。" }],
  }];

  const markdown = buildReviewMarkdown(run);

  expect(markdown).toContain("- R1 · 通过 · 2026-11-27T00:00:00.000Z");
  expect(markdown).toContain("  > 备注：修正后可预约。\n\n  - 复测前记录 · 未通过\n\n    > 备注：页面无可预约时段。\n    > 已复现。");
});

test("exports clickable evidence for current and historical outcomes without leaking history into issue reports", () => {
  const run = reviewWithQuestions([]);
  const current = {
    requirementId: "R1",
    status: "failed" as const,
    note: "提交后未展示预约。",
    evidenceUrl: "https://evidence.example/artifact(1)*?id=a&copy;",
    history: [{
      status: "passed" as const, note: "", evidenceUrl: "http://evidence.example/earlier",
    }],
  };
  run.acceptanceResults = [current];

  const evidenceLink = "[证据链接](<https://evidence.example/artifact(1)*?id=a&amp;copy;>)";
  const markdown = buildReviewMarkdown(run);
  expect(markdown).toContain("- R1 · 未通过\n\n  > 备注：提交后未展示预约。\n\n  " + evidenceLink);
  expect(markdown).toContain("  - 复测前记录 · 通过\n\n    [证据链接](<http://evidence.example/earlier>)");
  for (const issueReport of [buildReviewAcceptanceIssuesMarkdown(run), buildWorkspaceAcceptanceIssuesMarkdown([run])]) {
    expect(issueReport).toContain(evidenceLink);
    expect(issueReport).not.toContain("http://evidence.example/earlier");
  }

  run.acceptanceResults = [{ ...current, status: "passed" }];
  expect(buildReviewMarkdown(run)).toContain(evidenceLink);
  expect(buildReviewAcceptanceIssuesMarkdown(run)).toBeNull();
});

test("omits unsupported stored evidence URLs and evidence attached to pending results", () => {
  const run = reviewWithQuestions([]);
  for (const evidenceUrl of ["javascript:alert(1)", "/relative", "https://fixture@evidence.example/"]) {
    const current = { requirementId: "R1", status: "failed" as const, note: "", evidenceUrl };
    run.acceptanceResults = [current];
    expect(buildReviewMarkdown(run)).not.toContain("证据链接");
    expect(buildReviewAcceptanceIssuesMarkdown(run)).not.toContain("证据链接");
  }

  const pending = {
    requirementId: "R1", status: "pending" as const, note: "", evidenceUrl: "https://evidence.example/pending",
  };
  run.acceptanceResults = [pending];
  expect(buildReviewMarkdown(run)).not.toContain("证据链接");
});

test("exports current repair notes in every report and previous repair notes only with full acceptance history", () => {
  const run = reviewWithQuestions([]);
  const failed = {
    requirementId: "R1",
    status: "failed" as const,
    note: "预约仍提交失败。",
    repairNote: "补充开放时段校验。\r\n\r\n## 待复测步骤",
    history: [{ status: "failed" as const, note: "", repairNote: "第一次修复记录。\n重新加载时段。" }],
  };
  run.acceptanceResults = [failed];

  const markdown = buildReviewMarkdown(run);
  expect(markdown).toContain("  > 备注：预约仍提交失败。\n\n  > 修复说明 · 补充开放时段校验。\n  >\n  > \\#\\# 待复测步骤");
  expect(markdown).toContain("  - 复测前记录 · 未通过\n\n    > 修复说明 · 第一次修复记录。\n    > 重新加载时段。");

  for (const issueReport of [buildReviewAcceptanceIssuesMarkdown(run), buildWorkspaceAcceptanceIssuesMarkdown([run])]) {
    expect(issueReport).toContain("**修复说明**\n\n> 补充开放时段校验。\n>\n> \\#\\# 待复测步骤");
    expect(issueReport).not.toContain("第一次修复记录。");
  }
});

test("exports current retest handoff times in every report and prior handoffs only in full review history", () => {
  const run = reviewWithQuestions([]);
  const currentFailure = {
    requirementId: "R1",
    status: "failed" as const,
    note: "预约仍提交失败。",
    repairNote: "补齐开放时段校验",
    recordedAt: "2026-11-27T08:00:00.000Z",
    retestRequestedAt: "2026-11-28T08:00:00.000Z",
    history: [{
      status: "failed" as const,
      note: "页面没有可预约时段。",
      repairNote: "更新可预约时段",
      retestRequestedAt: "2026-11-24T08:00:00.000Z",
    }],
  };
  run.acceptanceResults = [currentFailure];

  const markdown = buildReviewMarkdown(run);
  expect(markdown).toContain("- R1 · 未通过 · 2026-11-27T08:00:00.000Z · 复测交接时间 · 2026-11-28T08:00:00.000Z");
  expect(markdown).toContain("  - 复测前记录 · 未通过 · 复测交接时间 · 2026-11-24T08:00:00.000Z");
  for (const issueReport of [buildReviewAcceptanceIssuesMarkdown(run), buildWorkspaceAcceptanceIssuesMarkdown([run])]) {
    expect(issueReport).toContain("复测交接时间 · 2026-11-28T08:00:00.000Z");
    expect(issueReport).not.toContain("2026-11-24T08:00:00.000Z");
  }
});

test("exports advice in its attempt and limits issue reports to the current failure", () => {
  const run = reviewWithQuestions([]);
  run.acceptanceResults = [{
    requirementId: "R1",
    status: "failed",
    note: "时段按钮仍可点击。",
    retestRequestedAt: "2026-11-28T08:00:00.000Z",
    retestAdvice: {
      model: { provider: SupportedAIProvider.OPENAI, model: "relay-review", viaRelay: true },
      steps: ["页面打开后检查列表\n- 将此行保留在第一步。", "核对可点击时段。"],
      expected: "页面不展示 <b>HTML</b>。\n\n1. 这行是字面文本。",
    },
    history: [{
      status: "failed",
      note: "早先的预约结果。",
      retestRequestedAt: "2026-11-24T08:00:00.000Z",
      retestAdvice: {
        model: { provider: SupportedAIProvider.DEEPSEEK, model: "history-model" },
        steps: ["重新打开历史预约任务。"],
        expected: "记录仍可查看。",
      },
    }],
  }];

  const markdown = buildReviewMarkdown(run);
  expect(markdown).toContain("  **复测建议**\n\n  模型 · GPT 中转站 · relay-review");
  expect(markdown).toContain("  1. 页面打开后检查列表\n     \\- 将此行保留在第一步。\n  2. 核对可点击时段。");
  expect(markdown).toContain("    1. 重新打开历史预约任务。");
  expect(markdown).toContain("模型 · DeepSeek · history-model");
  for (const issueReport of [buildReviewAcceptanceIssuesMarkdown(run), buildWorkspaceAcceptanceIssuesMarkdown([run])]) {
    expect(issueReport).toContain("**复测建议**\n\n模型 · GPT 中转站 · relay-review");
    expect(issueReport).toContain("1. 页面打开后检查列表\n   \\- 将此行保留在第一步。\n2. 核对可点击时段。");
    expect(issueReport).toContain("**预期结果**\n\n> 页面不展示 \\<b\\>HTML\\<\\/b\\>。\n>\n> 1\\. 这行是字面文本。");
    expect(issueReport).not.toContain("重新打开历史预约任务。");
  }
});

test("exports completed retest steps with their respective advice while preserving continuation indentation", () => {
  const run = reviewWithQuestions([]);
  const model = run.versions[0].analyst;
  run.acceptanceResults = [{
    requirementId: "R1", status: "failed", note: "仍可预约。", retestRequestedAt: "2026-11-28T08:00:00.000Z",
    retestAdvice: { model, steps: ["打开预约\n- 核对索引", "提交表单"], expected: "提示关闭。" },
    retestCompletedSteps: [0],
    history: [{
      status: "failed", note: "旧结果。", retestRequestedAt: "2026-11-24T08:00:00.000Z",
      retestAdvice: { model, steps: ["查看旧入口", "验证旧结果"], expected: "保留记录。" },
      retestCompletedSteps: [1],
    }],
  }];

  const markdown = buildReviewMarkdown(run);
  expect(markdown).toContain("  1. [x] 打开预约\n     \\- 核对索引\n  2. [ ] 提交表单");
  expect(markdown).toContain("    1. [ ] 查看旧入口\n    2. [x] 验证旧结果");
  for (const issueReport of [buildReviewAcceptanceIssuesMarkdown(run), buildWorkspaceAcceptanceIssuesMarkdown([run])]) {
    expect(issueReport).toContain("1. [x] 打开预约\n   \\- 核对索引\n2. [ ] 提交表单");
    expect(issueReport).not.toContain("2. [x] 验证旧结果");
  }
});

test("exports the changes between consecutive versions and only the latest confirmed answer", () => {
  const run = reviewWithQuestions([
    { id: "Q1", question: "何时开放？", blocking: true, answer: "原定 09:00 开放。", status: "answered" },
  ]);
  const first = run.versions[0];
  first.draft.requirements.push({
    id: "R2", title: "临时入口", rule: "使用临时入口。", acceptance: "临时入口可访问。",
  });
  const second: ReviewVersion = {
    ...first,
    draft: {
      ...first.draft,
      summary: "让学生预约开放时段的座位。",
      requirements: [
        { ...first.draft.requirements[0], rule: "每天 08:00 开放。" },
        { id: "R3", title: "查看预约", rule: "展示预约信息。", acceptance: "成功预约后可查看信息。" },
      ],
      questions: [{ ...first.draft.questions[0], answer: "每天 08:00 开放。", status: "answered" }],
    },
  };
  const third: ReviewVersion = {
    ...second,
    draft: {
      ...second.draft,
      questions: [{ ...second.draft.questions[0], status: "applied" }],
    },
  };
  run.versions.push(second, third);

  const markdown = buildReviewMarkdown(run);

  expect(markdown).toContain("已确认版本：v3");
  expect(markdown).toContain("## 已确认事实\n\n### Q1 何时开放？\n\n- 用户确认：每天 08:00 开放。");
  expect(markdown).not.toContain("原定 09:00 开放。");
  expect(markdown).toContain([
    "## 版本变更记录",
    "",
    "### v1 → v2",
    "",
    "- 修改用户目标",
    "- 修改 R1（业务规则）",
    "- 新增 R3（标题、业务规则、验收条件）",
    "- 删除 R2（标题、业务规则、验收条件）",
    "- 修改 Q1（用户答复）",
    "",
    "### v2 → v3",
    "",
    "- 修改 Q1（处理状态）",
  ].join("\n"));
});

test("keeps resolved review notes and omits pairs with no draft changes", () => {
  const run = reviewWithQuestions([]);
  const first = run.versions[0];
  const second: ReviewVersion = {
    ...first,
    addressedIssues: [{
      id: "I1", requirementId: "R1", severity: "suggestion", problem: "需补评审备注", suggestion: "补充备注",
    }],
  };
  const third: ReviewVersion = {
    ...first,
    draft: { ...first.draft, summary: "支持学生查看可预约座位。" },
  };
  run.versions.push(second, third);

  const markdown = buildReviewMarkdown(run);

  expect(markdown).toContain("### v2 处理的意见");
  expect(markdown).not.toContain("### v1 → v2");
  expect(markdown).toContain("### v2 → v3\n\n- 修改用户目标");
});

test("refuses export while a critical question is unanswered", () => {
  const run = reviewWithQuestions([
    { id: "Q1", question: "何时开放？", blocking: true, answer: "", status: "pending" },
  ]);

  expect(buildReviewMarkdown(run)).toBeNull();
  const createElement = jest.spyOn(document, "createElement");
  exportApprovedReview(run);
  expect(createElement).not.toHaveBeenCalled();
  createElement.mockRestore();
});

test("does not export an answer as a confirmed fact before it is applied", () => {
  const run = reviewWithQuestions([
    { id: "Q1", question: "何时开放？", blocking: false, answer: "每天 08:00 至 22:00。", status: "answered" },
  ]);

  expect(buildReviewMarkdown(run)).toBeNull();
});

test("refuses export when the latest review has a blocking issue", () => {
  const run = reviewWithQuestions([]);
  run.versions[0].review!.issues = [{
    id: "I1", requirementId: "R1", severity: "blocking", problem: "验收条件不明确", suggestion: "补充验收条件",
  }];

  expect(buildReviewMarkdown(run)).toBeNull();
});

test("requires the user's confirmation before export", () => {
  const run = reviewWithQuestions([]);
  delete run.approvedAt;

  expect(buildReviewMarkdown(run)).toBeNull();
});

test("an earlier reviewed version does not permit exporting an unreviewed latest version", () => {
  const run = reviewWithQuestions([]);
  const next: ReviewVersion = {
    ...run.versions[0],
    draft: { ...run.versions[0].draft, summary: "尚未复评的新稿。" },
    review: undefined,
  };
  run.versions.push(next);

  expect(buildReviewMarkdown(run)).toBeNull();
});

test("reports only latest failed items, with actual notes and separate reference cases", () => {
  const run = reviewWithQuestions([]);
  const first = run.versions[0];
  run.versions.push({
    ...first,
    draft: {
      ...first.draft,
      requirements: [
        ...first.draft.requirements,
        { id: "R2", title: "取消预约", rule: "提前取消。", acceptance: "取消后释放座位。\r\n座位状态更新为可预约。" },
        { id: "R3", title: "查看预约", rule: "展示预约。", acceptance: "显示预约时间。" },
        { id: "R4", title: "预约提醒", rule: "发送提醒。", acceptance: "显示即将开始的预约。" },
      ],
    },
  });
  run.acceptanceResults = [
    { requirementId: "R1", status: "passed", note: "", history: [{ status: "failed", note: "已修复的旧问题。" }] },
    { requirementId: "R2", status: "failed", note: "取消后座位未释放。\r\n\r\n## 复现细节", recordedAt: "2026-11-27T08:00:00.000Z" },
    { requirementId: "R3", status: "pending", note: "尚未执行。" },
    { requirementId: "R4", status: "failed", note: " \n " },
    { requirementId: "R99", status: "failed", note: "不存在的需求。" },
  ];
  run.acceptancePlan = {
    model: first.analyst,
    cases: [{
      requirementId: "R2", scenario: "取消有效预约",
      steps: ["打开已有预约\n选择取消", "重新查看座位状态"], expected: "座位可再次预约。",
    }],
  };

  const markdown = buildReviewAcceptanceIssuesMarkdown(run);

  expect(markdown).toContain("# 座位预约 · 验收问题清单\n\n已确认版本 · v2");
  expect(markdown).toContain("## R2 取消预约");
  expect(markdown).toContain("> 取消后释放座位。\n> 座位状态更新为可预约。");
  expect(markdown).toContain("**实际结果**\n\n> 取消后座位未释放。\n>\n> \\#\\# 复现细节");
  expect(markdown).toContain("记录时间 · 2026-11-27T08:00:00.000Z");
  expect(markdown).toContain("### 参考验收用例\n\n**场景**\n\n> 取消有效预约");
  expect(markdown).toContain("1. 打开已有预约\n   选择取消\n2. 重新查看座位状态");
  expect(markdown).toContain("**预期结果**\n\n> 座位可再次预约。");
  expect(markdown).toContain("## R4 预约提醒");
  expect(markdown).toContain("未填写验收备注。");
  expect(markdown).toContain("暂无参考验收用例。");
  expect(markdown).not.toMatch(/## R1 |## R3 |R99|已修复的旧问题/);
});

test("skips downloading an issue report when no current confirmed requirement has failed", () => {
  const run = reviewWithQuestions([]);
  run.acceptanceResults = [{
    requirementId: "R1", status: "passed", note: "", history: [{ status: "failed", note: "旧结果" }],
  }];
  const download = jest.spyOn(reviewFile, "downloadReviewFile").mockImplementation(() => {});
  expect(buildReviewAcceptanceIssuesMarkdown(run)).toBeNull();
  exportReviewAcceptanceIssues(run);
  expect(download).not.toHaveBeenCalled();

  run.acceptanceResults[0].status = "failed";
  delete run.approvedAt;
  expect(buildReviewAcceptanceIssuesMarkdown(run)).toBeNull();
  exportReviewAcceptanceIssues(run);
  expect(download).not.toHaveBeenCalled();
  download.mockRestore();
});

test("downloads a separate issue list with a sanitized filename", () => {
  const run = reviewWithQuestions([]);
  run.title = "座位/预约";
  run.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "预约失败" }];
  const singleTaskMarkdown = [
    "# 座位/预约 · 验收问题清单",
    "",
    "已确认版本 · v1",
    "",
    "## R1 预约",
    "",
    "**验收条件**",
    "",
    "> 开放时段可预约。",
    "",
    "**实际结果**",
    "",
    "> 预约失败",
    "",
    "### 参考验收用例",
    "",
    "暂无参考验收用例。",
    "",
  ].join("\n");
  expect(buildReviewAcceptanceIssuesMarkdown(run)).toBe(singleTaskMarkdown);
  const download = jest.spyOn(reviewFile, "downloadReviewFile").mockImplementation(() => {});
  exportReviewAcceptanceIssues(run);
  expect(download).toHaveBeenCalledWith(
    singleTaskMarkdown,
    "座位-预约-验收问题清单.md",
    "text/markdown;charset=utf-8",
  );
  download.mockRestore();
});

test("groups duplicate requirement IDs by task in input order and preserves case ownership", () => {
  const first = { ...reviewWithQuestions([]), id: "task-2", title: "预约\n#第一批" };
  const second = { ...reviewWithQuestions([]), id: "task-1", title: "预约第二批" };
  first.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "首批未显示时段" }];
  second.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "第二批提交失败" }];
  second.versions.push({ ...second.versions[0] });
  second.acceptancePlan = {
    model: second.versions[0].analyst,
    cases: [{
      requirementId: "R1", scenario: "检查第二批预约",
      steps: ["打开预约页", "提交预约"], expected: "预约成功",
    }],
  };

  const markdown = buildWorkspaceAcceptanceIssuesMarkdown([first, second]);
  const [header, firstTask, secondTask] = markdown?.split(/^## /m) ?? [];

  expect(header).toBe("# 跨任务验收问题清单\n\n");
  expect(firstTask).toContain("预约 \\#第一批\n\n任务编号 · task-2\n\n已确认版本 · v1\n\n### R1 预约");
  expect(firstTask).toContain("> 首批未显示时段");
  expect(firstTask).toContain("#### 参考验收用例\n\n暂无参考验收用例。");
  expect(firstTask).not.toContain("检查第二批预约");
  expect(secondTask).toContain("预约第二批\n\n任务编号 · task-1\n\n已确认版本 · v2\n\n### R1 预约");
  expect(secondTask).toContain("> 第二批提交失败");
  expect(secondTask).toContain("#### 参考验收用例\n\n**场景**\n\n> 检查第二批预约");
  expect(secondTask).toContain("1. 打开预约页\n2. 提交预约");
});

test("omits unapproved, invalid and clear task scopes and skips download when all are omitted", () => {
  const failed = reviewWithQuestions([]);
  failed.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "预约失败" }];
  const unapproved = { ...failed, id: "unapproved", approvedAt: undefined };
  const invalid = { ...failed, id: "invalid", versions: [{ ...failed.versions[0], review: undefined }] };
  const passed = { ...reviewWithQuestions([]), id: "passed" };
  passed.acceptanceResults = [{
    requirementId: "R1", status: "passed", note: "", history: [{ status: "failed", note: "旧问题" }],
  }];
  const empty = { ...reviewWithQuestions([]), id: "empty" };
  const omitted = [unapproved, invalid, passed, empty];

  expect(buildWorkspaceAcceptanceIssuesMarkdown([])).toBeNull();
  expect(buildWorkspaceAcceptanceIssuesMarkdown(omitted)).toBeNull();
  expect(buildWorkspaceAcceptanceIssuesMarkdown([...omitted, failed]))
    .toBe(buildWorkspaceAcceptanceIssuesMarkdown([failed]));

  const download = jest.spyOn(reviewFile, "downloadReviewFile").mockImplementation(() => {});
  exportWorkspaceAcceptanceIssues(omitted);
  expect(download).not.toHaveBeenCalled();
  download.mockRestore();
});

test("downloads one cross-task issue report", () => {
  const run = reviewWithQuestions([]);
  run.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "预约失败" }];
  const download = jest.spyOn(reviewFile, "downloadReviewFile").mockImplementation(() => {});
  exportWorkspaceAcceptanceIssues([run]);
  expect(download).toHaveBeenCalledTimes(1);
  expect(download).toHaveBeenCalledWith(
    buildWorkspaceAcceptanceIssuesMarkdown([run]),
    "跨任务验收问题清单.md",
    "text/markdown;charset=utf-8",
  );
  download.mockRestore();
});

function completedReview(): RequirementReview {
  const run = reviewWithQuestions([]);
  run.acceptanceCompletedAt = "2026-12-01T08:00:00.000Z";
  run.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "内部验收备注" }];
  return run;
}

test("brief lists completed tasks in input order and safely renders their saved summaries", () => {
  const first = { ...completedReview(), id: "task-2", title: "预约\n#第二批" };
  first.acceptanceSummary = {
    model: { provider: SupportedAIProvider.OPENAI, model: "summary#model", viaRelay: true },
    text: "  已核对预约。\n\n## 原样文字 <img src=test>  ",
  };
  first.acceptanceResults![0].evidenceUrl = "https://evidence.example/private";
  const second = { ...completedReview(), id: "task-1", title: "归档列表", archived: true };
  const previous = second.versions[0];
  second.versions.push({
    ...previous,
    draft: {
      ...previous.draft,
      requirements: [
        ...previous.draft.requirements,
        { id: "R2", title: "查看座位", rule: "显示座位", acceptance: "显示已预约的座位" },
      ],
    },
  });
  second.acceptanceResults!.push({ requirementId: "R2", status: "passed", note: "" });

  const markdown = buildWorkspaceAcceptanceBriefMarkdown([first, second]);
  const [header, firstTask, secondTask] = markdown?.split(/^## /m) ?? [];

  expect(header).toBe("# 验收交付简报\n\n");
  expect(firstTask).toContain([
    "预约 \\#第二批",
    "",
    "任务编号 · task-2",
    "",
    "已确认版本 · v1",
    "",
    "验收完成时间 · 2026-12-01T08:00:00.000Z",
    "",
    "验收通过 · 1 项",
    "",
    "### 验收交付摘要",
    "",
    "模型 · GPT 中转站 · summary\\#model",
    "",
    "> 已核对预约。",
    ">",
    "> \\#\\# 原样文字 \\<img src=test\\>",
  ].join("\n"));
  expect(secondTask).toContain("归档列表\n\n任务编号 · task-1\n\n已确认版本 · v2");
  expect(secondTask).toContain("验收通过 · 2 项");
  expect(secondTask).toContain("尚未生成交付摘要。");
  expect(markdown).not.toContain("内部验收备注");
  expect(markdown).not.toContain("https://evidence.example/private");
});

test("brief retains eligible tasks even if the saved summary text or model is invalid", () => {
  const run = completedReview();
  const model = run.versions[0].analyst;
  run.acceptanceSummary = { model, text: "  " };
  expect(buildWorkspaceAcceptanceBriefMarkdown([run])).toContain("尚未生成交付摘要。");

  run.acceptanceSummary = { model: { ...model, model: "" }, text: "无效的模型记录" };
  const markdown = buildWorkspaceAcceptanceBriefMarkdown([run]);
  expect(markdown).toContain("尚未生成交付摘要。");
  expect(markdown).not.toContain("无效的模型记录");
});

test("brief preview captures eligible sections in input order and exports a selected subset", () => {
  const first = { ...completedReview(), id: "task-2", title: "同名任务" };
  const second = { ...completedReview(), id: "task-1", title: "同名任务" };
  const pending = { ...completedReview(), id: "task-3", acceptanceCompletedAt: undefined };
  const runs = [first, pending, second];
  const fullMarkdown = buildWorkspaceAcceptanceBriefMarkdown(runs);
  const secondMarkdown = buildWorkspaceAcceptanceBriefMarkdown([second]);
  const preview = createWorkspaceAcceptanceBriefPreview(runs);
  first.title = "打开预览后的标题";
  second.acceptanceCompletedAt = undefined;

  expect(preview?.tasks).toEqual([
    { id: "task-2", title: "同名任务" },
    { id: "task-1", title: "同名任务" },
  ]);
  expect(preview?.buildMarkdown(new Set(["task-1", "task-2"]))).toBe(fullMarkdown);
  expect(preview?.buildMarkdown(new Set(["task-1", "task-3"]))).toBe(secondMarkdown);
  expect(preview?.buildMarkdown(new Set(["task-3"]))).toBeNull();
  expect(preview?.buildMarkdown(new Set())).toBeNull();
  expect(createWorkspaceAcceptanceBriefPreview([pending])).toBeNull();
});

test("brief preview optionally exports only captured current evidence for selected completed tasks", () => {
  const first = { ...completedReview(), id: "selected" };
  const requirements = first.versions[0].draft.requirements;
  requirements[0].title = "预约\n[结果]";
  requirements.push(
    { ...requirements[0], id: "R2", title: "查看座位" },
    { ...requirements[0], id: "R3", title: "无效证据" },
  );
  first.acceptanceResults = [
    { requirementId: "R3", status: "passed", note: "", evidenceUrl: "https://user@evidence.example/private" },
    { requirementId: "R2", status: "passed", note: "", evidenceUrl: "http://evidence.example/second" },
    {
      requirementId: "R1", status: "passed", note: "内部验收备注",
      evidenceUrl: "https://evidence.example/current(1)?a=1&b=2",
      history: [{ status: "failed", note: "旧验收备注", evidenceUrl: "https://evidence.example/old" }],
      retestDraft: { status: "passed", note: "未保存复测", evidenceUrl: "https://evidence.example/draft" },
    },
  ];
  const noEvidence = { ...completedReview(), id: "no-evidence" };
  const excluded = { ...completedReview(), id: "excluded" };
  excluded.acceptanceResults![0].evidenceUrl = "https://evidence.example/excluded";
  const unfinished = { ...excluded, id: "unfinished", acceptanceCompletedAt: undefined };
  const preview = createWorkspaceAcceptanceBriefPreview([first, noEvidence, excluded, unfinished]);
  const defaultMarkdown = buildWorkspaceAcceptanceBriefMarkdown([first]);
  const selectedIds = new Set([first.id, unfinished.id]);

  first.acceptanceResults[2].evidenceUrl = "https://evidence.example/changed-after-preview";
  expect(preview?.buildMarkdown(selectedIds)).toBe(defaultMarkdown);
  expect(preview?.buildMarkdown(selectedIds, false)).toBe(defaultMarkdown);
  expect(preview?.buildMarkdown(selectedIds, true)).toBe(defaultMarkdown + [
    "",
    "### 验收证据链接",
    "",
    "- R1 预约 \\[结果\\] · [证据链接](<https://evidence.example/current(1)?a=1&amp;b=2>)",
    "- R2 查看座位 · [证据链接](<http://evidence.example/second>)",
    "",
  ].join("\n"));
  expect(preview?.buildMarkdown(new Set([noEvidence.id]), true)).toBe(
    buildWorkspaceAcceptanceBriefMarkdown([noEvidence]) + "\n### 验收证据链接\n\n暂无证据链接。\n",
  );
  expect(preview?.buildMarkdown(new Set(), true)).toBeNull();
});

test("brief omits unfinished and invalid tasks and skips download for an empty scope", () => {
  const completed = completedReview();
  const ineligible = [
    { ...completed, approvedAt: undefined },
    { ...completed, acceptanceCompletedAt: undefined },
    { ...completed, acceptanceCompletedAt: "invalid" },
    { ...completed, acceptanceResults: [] },
    { ...completed, acceptanceResults: [{ requirementId: "R1", status: "failed" as const, note: "预约失败" }] },
    { ...completed, versions: [{ ...completed.versions[0], review: undefined }] },
  ];

  expect(buildWorkspaceAcceptanceBriefMarkdown([])).toBeNull();
  expect(buildWorkspaceAcceptanceBriefMarkdown(ineligible)).toBeNull();
  expect(buildWorkspaceAcceptanceBriefMarkdown([...ineligible, completed]))
    .toBe(buildWorkspaceAcceptanceBriefMarkdown([completed]));

  const download = jest.spyOn(reviewFile, "downloadReviewFile").mockImplementation(() => {});
  exportWorkspaceAcceptanceBrief(ineligible);
  expect(download).not.toHaveBeenCalled();
  download.mockRestore();
});

test("downloads one Markdown delivery brief", () => {
  const run = completedReview();
  const download = jest.spyOn(reviewFile, "downloadReviewFile").mockImplementation(() => {});
  exportWorkspaceAcceptanceBrief([run]);
  expect(download).toHaveBeenCalledTimes(1);
  expect(download).toHaveBeenCalledWith(
    buildWorkspaceAcceptanceBriefMarkdown([run]),
    "验收交付简报.md",
    "text/markdown;charset=utf-8",
  );
  download.mockRestore();
});

test("downloads every batch outcome in submitted order with literal titles and task IDs", () => {
  const items: readonly ReviewAcceptanceSummaryBatchItem[] = [
    { taskId: "task-2", title: "待处理", status: "queued" },
    { taskId: "task-1\r[一]", title: "已完成\r\n# <内容> **粗体**", status: "saved" },
    { taskId: "task-5", title: "生成失败", status: "failed" },
    { taskId: "task-3", title: "已过期", status: "skipped" },
    { taskId: "task-4", title: "生成失败", status: "failed" },
  ];
  const expected = [
    "# 批量验收摘要任务明细",
    "",
    "共 5 项 · 已保存 1 项 · 已跳过 1 项 · 生成失败 2 项 · 未开始 1 项",
    "",
    "## 任务结果",
    "",
    String.raw`- 待处理 · 任务编号 task\-2 · 未开始`,
    String.raw`- 已完成 \# \<内容\> \*\*粗体\*\* · 任务编号 task\-1 \[一\] · 已保存`,
    String.raw`- 生成失败 · 任务编号 task\-5 · 生成失败`,
    String.raw`- 已过期 · 任务编号 task\-3 · 已跳过`,
    String.raw`- 生成失败 · 任务编号 task\-4 · 生成失败`,
    "",
  ].join("\n");
  expect(buildAcceptanceSummaryBatchReportMarkdown(items)).toBe(expected);
  const download = jest.spyOn(reviewFile, "downloadReviewFile").mockImplementation(() => {});
  exportAcceptanceSummaryBatchReport(items);
  expect(download).toHaveBeenCalledTimes(1);
  expect(download).toHaveBeenCalledWith(expected, "批量验收摘要任务明细.md", "text/markdown;charset=utf-8");
  download.mockRestore();
});

test("does not download batch details for empty or running batches", () => {
  const running: readonly ReviewAcceptanceSummaryBatchItem[] = [
    { taskId: "first", title: "已完成", status: "saved" },
    { taskId: "second", title: "处理中", status: "running" },
  ];
  expect(buildAcceptanceSummaryBatchReportMarkdown([])).toBeNull();
  expect(buildAcceptanceSummaryBatchReportMarkdown(running)).toBeNull();
  const download = jest.spyOn(reviewFile, "downloadReviewFile").mockImplementation(() => {});
  exportAcceptanceSummaryBatchReport([]);
  exportAcceptanceSummaryBatchReport(running);
  expect(download).not.toHaveBeenCalled();
  download.mockRestore();
});

function retestRun(id: string, title: string, retestRequestedAt?: string): RequirementReview {
  const run = { ...reviewWithQuestions([]), id, title };
  run.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "内部验收备注", retestRequestedAt }];
  return run;
}

test("retest execution uses the exact filtered queue order and preserves each task's step state", () => {
  const withoutAdvice = retestRun("task-1", "尚无建议", "2026-12-01T01:00:00.000Z");
  const partial = retestRun("task-2", "预约\n#有进度", "2026-12-01T02:00:00.000Z");
  partial.versions[0].draft.requirements[0].acceptance = "可以预约 [座位]。\n保持 <页面> 可点。";
  const partialAdvice = {
    model: partial.versions[0].analyst, steps: ["打开页面", "提交预约"], expected: "完成预约。",
  };
  Object.assign(partial.acceptanceResults![0], {
    repairNote: "修复 **时段**。", retestAdvice: partialAdvice, retestCompletedSteps: [1, 1, 7],
    evidenceUrl: "https://evidence.example/private",
  });
  const complete = retestRun("task-3", "本轮步骤完成", "2026-12-01T03:00:00.000Z");
  Object.assign(complete.acceptanceResults![0], { retestAdvice: partialAdvice, retestCompletedSteps: [0, 1] });
  const untouched = retestRun("task-0", "已有建议", "2026-12-01T00:00:00.000Z");
  untouched.acceptanceResults![0].retestAdvice = partialAdvice;
  const runs = [complete, partial, withoutAdvice, untouched];

  const markdown = buildWorkspaceRetestExecutionMarkdown(runs, "all");
  expect(markdown).toContain("# 复测执行单\n\n筛选 · 全部条目 · 4 项");
  expect(markdown?.match(/^## .*$/gm)).toEqual([
    "## 已有建议 · R1 预约",
    "## 尚无建议 · R1 预约",
    "## 预约 \\#有进度 · R1 预约",
    "## 本轮步骤完成 · R1 预约",
  ]);
  const partialSection = markdown?.split("## 预约 \\#有进度 · R1 预约")[1]?.split(/^## /m)[0];
  expect(partialSection).toContain("任务编号 · task-2\n\n复测交接时间 · 2026-12-01T02:00:00.000Z");
  expect(partialSection).toContain("**验收条件**\n\n> 可以预约 \\[座位\\]。\n> 保持 \\<页面\\> 可点。");
  expect(partialSection).toContain("**修复说明**\n\n> 修复 \\*\\*时段\\*\\*。");
  expect(partialSection).toContain("已完成 1/2 步");
  expect(partialSection).toContain("模型 · OpenAI · test-model");
  expect(partialSection).toContain("1. [ ] 打开页面\n2. [x] 提交预约");
  expect(partialSection).toContain("**预期结果**\n\n> 完成预约。");
  expect(markdown).not.toContain("内部验收备注");
  expect(markdown).not.toContain("https://evidence.example/private");

  const incomplete = buildWorkspaceRetestExecutionMarkdown(runs, "incomplete");
  expect(incomplete).toContain("筛选 · 步骤待完成 · 2 项");
  expect(incomplete).toContain("已完成 0/2 步");
  expect(incomplete).toContain("1. [ ] 打开页面\n2. [ ] 提交预约");
  expect(incomplete).not.toContain("尚未生成复测建议。");
  expect(incomplete).not.toContain("## 本轮步骤完成");
  expect(buildReviewAcceptanceIssuesMarkdown(untouched)).toContain("1. 打开页面\n2. 提交预约");

  const needsAdvice = buildWorkspaceRetestExecutionMarkdown(runs, "needs-advice");
  expect(needsAdvice).toContain("筛选 · 待生成建议 · 1 项");
  expect(needsAdvice).toContain("尚未生成复测建议。");
  expect(needsAdvice?.match(/^## .*$/gm)).toEqual(["## 尚无建议 · R1 预约"]);

  const completeSteps = buildWorkspaceRetestExecutionMarkdown(runs, "complete");
  expect(completeSteps).toContain("筛选 · 步骤已完成 · 1 项");
  expect(completeSteps).toContain("1. [x] 打开页面\n2. [x] 提交预约");
  expect(completeSteps?.match(/^## .*$/gm)).toEqual(["## 本轮步骤完成 · R1 预约"]);
});

test("only current, approved, handed-off failures can trigger a retest execution download", () => {
  const run = retestRun("task-1", "待复测", "2026-12-01T01:00:00.000Z");
  const ineligible = [
    { ...run, id: "archived", archived: true },
    { ...run, id: "unapproved", approvedAt: undefined },
    { ...run, id: "completed", acceptanceCompletedAt: "2026-12-01T02:00:00.000Z" },
    { ...run, id: "passed", acceptanceResults: [{ requirementId: "R1", status: "passed" as const, note: "" }] },
    retestRun("invalid", "无效交接", "invalid-time"),
    retestRun("repair", "待修复"),
  ];
  expect(buildWorkspaceRetestExecutionMarkdown(ineligible, "all")).toBeNull();
  expect(buildWorkspaceRetestExecutionMarkdown([...ineligible, run], "all"))
    .toBe(buildWorkspaceRetestExecutionMarkdown([run], "all"));

  const download = jest.spyOn(reviewFile, "downloadReviewFile").mockImplementation(() => {});
  exportWorkspaceRetestExecution([run], "complete");
  expect(download).not.toHaveBeenCalled();
  exportWorkspaceRetestExecution([run], "needs-advice");
  expect(download).toHaveBeenCalledTimes(1);
  expect(download).toHaveBeenCalledWith(
    buildWorkspaceRetestExecutionMarkdown([run], "needs-advice"),
    "复测执行单.md",
    "text/markdown;charset=utf-8",
  );
  download.mockRestore();
});
