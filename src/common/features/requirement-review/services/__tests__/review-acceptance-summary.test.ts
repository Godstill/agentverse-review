import { DEFAULT_REVIEW_MODELS, type RequirementReview } from "../../types";
import {
  getReviewAcceptanceSummaryInput,
  getReviewAcceptanceSummaryTarget,
  isCurrentReviewAcceptanceSummaryTarget,
  parseReviewAcceptanceSummaryText,
  saveWorkspaceAcceptanceSummary,
} from "../review-acceptance-summary";
import { getReviewTaskSummary } from "../review-workspace";

function completedRun(): RequirementReview {
  const model = DEFAULT_REVIEW_MODELS.reviewer;
  return {
    id: "reservation-test",
    title: "座位预约",
    brief: "原始需求正文",
    approvedAt: "2026-12-01T00:00:00.000Z",
    acceptanceCompletedAt: "2026-12-01T02:00:00.000Z",
    versions: [{
      draft: {
        summary: "已有摘要",
        requirements: [{ id: "R1", title: "预约", rule: "用户预约座位", acceptance: "显示预约座位" }],
        questions: [],
      },
      analyst: model,
      addressedIssues: [],
      review: { reviewer: model, issues: [] },
    }],
    acceptanceResults: [{
      requirementId: "R1",
      status: "passed",
      note: "页面显示预约座位",
      evidenceUrl: "https://evidence.example/current",
      history: [
        { status: "pending", note: "待执行" },
        { status: "failed", note: "页面未刷新", evidenceUrl: "https://evidence.example/old" },
        { status: "passed", note: "之前已核对" },
        {
          status: "failed",
          note: "返回页面后未显示座位",
          repairNote: "修复缓存",
          retestAdvice: { model, steps: ["重新打开页面"], expected: "显示座位" },
        },
      ],
    }],
  };
}

test("summary input includes only approved acceptance facts and preserves saved failure order", () => {
  expect(getReviewAcceptanceSummaryInput({ ...completedRun(), archived: true })).toEqual({
    title: "座位预约",
    items: [{
      requirementId: "R1",
      title: "预约",
      criterion: "显示预约座位",
      note: "页面显示预约座位",
      failures: [
        { note: "页面未刷新", repairNote: "" },
        { note: "返回页面后未显示座位", repairNote: "修复缓存" },
      ],
    }],
  });
});

test("summary input requires valid manual completion and every confirmed item to pass", () => {
  const run = completedRun();
  expect(getReviewAcceptanceSummaryInput({ ...run, acceptanceCompletedAt: undefined })).toBeUndefined();
  expect(getReviewAcceptanceSummaryInput({ ...run, acceptanceCompletedAt: "invalid" })).toBeUndefined();
  expect(getReviewAcceptanceSummaryInput({ ...run, approvedAt: undefined })).toBeUndefined();
  expect(getReviewAcceptanceSummaryInput({ ...run, acceptanceResults: [] })).toBeUndefined();
  run.acceptanceResults![0].status = "failed";
  expect(getReviewAcceptanceSummaryInput(run)).toBeUndefined();
});

test("summary text trims whitespace and enforces the 1200-character limit", () => {
  const max = "字".repeat(1200);
  expect(parseReviewAcceptanceSummaryText("  第一段。\n\n第二段。  ")).toBe("第一段。\n\n第二段。");
  expect(parseReviewAcceptanceSummaryText("  " + max + " ")).toBe(max);
  expect(parseReviewAcceptanceSummaryText(max + "字")).toBeUndefined();
  expect(parseReviewAcceptanceSummaryText(" \n ")).toBeUndefined();
  expect(parseReviewAcceptanceSummaryText(5)).toBeUndefined();
});

test("batch targets include the scope of a completed task still missing its summary", () => {
  const run = completedRun();
  const summarised = { ...run, acceptanceSummary: { model: DEFAULT_REVIEW_MODELS.reviewer, text: "预约项通过。" } };
  expect(getReviewAcceptanceSummaryTarget(run)).toEqual({
    taskId: run.id,
    approvedAt: run.approvedAt,
    versionCount: 1,
    completedAt: run.acceptanceCompletedAt,
    input: getReviewAcceptanceSummaryInput(run),
  });
  expect(getReviewAcceptanceSummaryTarget({ ...run, archived: true })).toBeUndefined();
  expect(getReviewAcceptanceSummaryTarget({ ...run, acceptanceCompletedAt: undefined })).toBeUndefined();
  expect(getReviewAcceptanceSummaryTarget({ ...run, acceptanceCompletedAt: "invalid" })).toBeUndefined();
  expect(getReviewAcceptanceSummaryTarget(summarised)).toBeUndefined();
  expect(getReviewTaskSummary(summarised).hasAcceptanceSummary).toBe(true);
  expect(getReviewTaskSummary(run)).not.toHaveProperty("hasAcceptanceSummary");
  expect(getReviewTaskSummary({ ...summarised, acceptanceCompletedAt: undefined })).not.toHaveProperty("hasAcceptanceSummary");
});

test("batch targets become stale only when their scope or exact summary input changes", () => {
  const run = completedRun();
  const target = getReviewAcceptanceSummaryTarget(run)!;
  const first = run.acceptanceResults![0];
  expect(isCurrentReviewAcceptanceSummaryTarget(run, target)).toBe(true);
  expect(isCurrentReviewAcceptanceSummaryTarget({
    ...run, acceptanceResults: [{ ...first, evidenceUrl: "https://evidence.example/changed" }],
  }, target)).toBe(true);
  for (const changed of [
    { ...run, title: "改名的任务" },
    { ...run, approvedAt: "2026-12-01T00:01:00.000Z" },
    { ...run, versions: [...run.versions, run.versions[0]] },
    { ...run, acceptanceCompletedAt: "2026-12-01T02:01:00.000Z" },
    { ...run, acceptanceResults: [{ ...first, note: "改后的结果" }] },
    { ...run, acceptanceResults: [{ ...first, history: [{ status: "failed", note: "补录失败" }] }] },
  ] satisfies RequirementReview[]) {
    expect(isCurrentReviewAcceptanceSummaryTarget(changed, target)).toBe(false);
  }
});

test("batch save keeps other records and refuses to overwrite a summary or save a stale target", () => {
  const run = completedRun();
  const target = getReviewAcceptanceSummaryTarget(run)!;
  const other = { ...completedRun(), id: "other-task" };
  const workspace = { runs: [run, other], activeRunId: other.id };
  const summary = { model: DEFAULT_REVIEW_MODELS.reviewer, text: "预约项通过。" };
  const saved = saveWorkspaceAcceptanceSummary(workspace, target, summary);
  expect(saved.runs[0]).toEqual({ ...run, acceptanceSummary: summary });
  expect(saved.runs[1]).toBe(other);
  expect(saved.activeRunId).toBe(other.id);
  expect(workspace.runs[0].acceptanceSummary).toBeUndefined();
  expect(saveWorkspaceAcceptanceSummary(saved, target, { ...summary, text: "另一个摘要。" })).toBe(saved);

  const changed = { ...workspace, runs: [{ ...run, archived: true }, other] };
  expect(saveWorkspaceAcceptanceSummary(changed, target, summary)).toBe(changed);
  const missing = { ...workspace, runs: [other] };
  expect(saveWorkspaceAcceptanceSummary(missing, target, summary)).toBe(missing);
});
