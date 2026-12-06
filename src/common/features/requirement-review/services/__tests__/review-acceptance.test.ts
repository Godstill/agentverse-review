import { DEFAULT_REVIEW_MODELS, type RequirementReview, type ReviewAcceptanceResult } from "../../types";
import {
  ReviewAcceptanceEvidenceError,
  saveReviewAcceptance,
  saveReviewAcceptanceRepair,
  saveReviewRetestAdvice,
  saveReviewRetestDraft,
  setReviewAcceptanceRetestRequested,
  setReviewRetestStepCompleted,
} from "../review-acceptance";
import { buildReviewAcceptanceIssuesMarkdown, buildReviewMarkdown, buildWorkspaceRetestExecutionMarkdown } from "../review-document";
import { readReviewRetestCompletedSteps } from "../review-retest-advice";

function failedReview(): { run: RequirementReview; failure: ReviewAcceptanceResult } {
  const model = DEFAULT_REVIEW_MODELS.reviewer;
  const failure: ReviewAcceptanceResult = {
    requirementId: "R1",
    status: "failed",
    note: "取消预约后，列表仍显示该记录。",
    evidenceUrl: "https://evidence.example/failed",
    recordedAt: "2026-12-01T08:00:00.000Z",
    repairNote: "原修复说明",
    history: [{ status: "passed", note: "首次检查通过" }],
  };
  const run: RequirementReview = {
    id: "reservations",
    title: "座位预约",
    brief: "支持学生预约座位。",
    approvedAt: "2026-12-01T07:00:00.000Z",
    versions: [{
      draft: {
        summary: "预约座位",
        requirements: [{ id: "R1", title: "取消预约", rule: "允许取消", acceptance: "列表不再显示已取消预约" }],
        questions: [],
      },
      analyst: model,
      addressedIssues: [],
      review: { reviewer: model, issues: [] },
    }],
    acceptanceResults: [failure],
  };
  return { run, failure };
}

test("hands off a current failure with its trimmed repair note in one pure update", () => {
  const { run, failure } = failedReview();
  const original = JSON.stringify(run);

  const updated = setReviewAcceptanceRetestRequested(run, failure, true, "  刷新取消后的列表。\n\n补上回归。  ");
  const result = updated.acceptanceResults![0];

  expect(result).toEqual({
    ...failure,
    repairNote: "刷新取消后的列表。\n\n补上回归。",
    retestRequestedAt: expect.any(String),
  });
  expect(new Date(result.retestRequestedAt!).toISOString()).toBe(result.retestRequestedAt);
  expect(JSON.stringify(run)).toBe(original);
});

test("leaves missing, stale, archived or invalid combined handoffs unchanged", () => {
  const { run, failure } = failedReview();
  const archived = { ...run, archived: true };

  expect(setReviewAcceptanceRetestRequested(run, failure, true, " \n ")).toBe(run);
  expect(setReviewAcceptanceRetestRequested(run, failure, false, "填写修复")).toBe(run);
  expect(setReviewAcceptanceRetestRequested(run, { ...failure, note: "过期记录" }, true, "填写修复")).toBe(run);
  expect(setReviewAcceptanceRetestRequested(run, { ...failure, requirementId: "R99" }, true, "填写修复")).toBe(run);
  expect(setReviewAcceptanceRetestRequested(archived, failure, true, "填写修复")).toBe(archived);
});

test("standalone handoff and withdrawal still work without replacing the repair note", () => {
  const { run, failure } = failedReview();
  const handedOff = setReviewAcceptanceRetestRequested(run, failure, true);
  const current = handedOff.acceptanceResults![0];

  expect(current).toEqual({ ...failure, retestRequestedAt: expect.any(String) });
  expect(setReviewAcceptanceRetestRequested(handedOff, current, true, "不能替换原说明")).toBe(handedOff);
  expect(setReviewAcceptanceRetestRequested(handedOff, current, false, "不能撤回并改写")).toBe(handedOff);
  expect(setReviewAcceptanceRetestRequested(handedOff, current, false)).toEqual(run);
});

function retestReview() {
  const { run, failure } = failedReview();
  const advice = {
    model: DEFAULT_REVIEW_MODELS.reviewer,
    steps: ["取消预约", "重新打开列表"],
    expected: "列表只显示有效预约",
  };
  const handedOff: ReviewAcceptanceResult = {
    ...failure,
    retestRequestedAt: "2026-12-01T09:00:00.000Z",
    retestAdvice: advice,
  };
  return { run: { ...run, acceptanceResults: [handedOff] }, failure: handedOff, advice };
}

test("merges marks for the same retest advice and drops progress after unchecking everything", () => {
  const { run, failure } = retestReview();
  const second = setReviewRetestStepCompleted(run, failure, 1, true);
  const both = setReviewRetestStepCompleted(second, failure, 0, true);
  expect(both.acceptanceResults).toEqual([{ ...failure, retestCompletedSteps: [0, 1] }]);
  expect(run.acceptanceResults).toEqual([failure]);
  expect(setReviewRetestStepCompleted(both, failure, 1, true)).toBe(both);

  const unchecked = setReviewRetestStepCompleted(both, failure, 0, false);
  expect(unchecked.acceptanceResults?.[0].retestCompletedSteps).toEqual([1]);
  expect(setReviewRetestStepCompleted(unchecked, failure, 1, false)).toEqual(run);
});

test("blocks marks for old advice, invalid indexes, or a task no longer accepting edits", () => {
  const { run, failure, advice } = retestReview();
  const archived = { ...run, archived: true };
  const updated = saveReviewRetestAdvice(run, failure, { ...advice, steps: ["打开预约页面"] });
  expect(setReviewRetestStepCompleted(updated, failure, 0, true)).toBe(updated);
  expect(setReviewRetestStepCompleted(archived, failure, 0, true)).toBe(archived);
  expect(setReviewRetestStepCompleted(run, failure, 2, true)).toBe(run);
  expect(setReviewRetestStepCompleted(run, failure, -1, true)).toBe(run);
  expect(setReviewRetestStepCompleted(run, failure, 0.5, true)).toBe(run);
});

test("saves step marks in retest history and clears them when the current advice is reset", () => {
  const { run, failure, advice } = retestReview();
  const tracked = setReviewRetestStepCompleted(run, failure, 1, true);
  const passed = saveReviewAcceptance(tracked, failure, "passed", "复测结果符合预期。");
  expect(passed.acceptanceResults?.[0]).not.toHaveProperty("retestCompletedSteps");
  expect(passed.acceptanceResults?.[0].history?.at(-1)).toMatchObject({
    status: "failed", retestAdvice: advice, retestCompletedSteps: [1],
  });

  for (const reset of [
    saveReviewRetestAdvice(tracked, failure, advice),
    saveReviewAcceptanceRepair(tracked, failure, "根据记录修正列表过滤"),
    setReviewAcceptanceRetestRequested(tracked, failure, false),
  ]) {
    expect(reset.acceptanceResults?.[0]).not.toHaveProperty("retestCompletedSteps");
  }
});

test("normalizes stored step indexes without accepting malformed values", () => {
  expect(readReviewRetestCompletedSteps([2, 0, 2, 1.5, -1, "1", 3, null], 3)).toEqual([0, 2]);
  expect(readReviewRetestCompletedSteps({ 0: 0 }, 3)).toEqual([]);
});

test("drafts only the active retest while preserving the failure, progress and official exports", () => {
  const { run, failure } = retestReview();
  const tracked = setReviewRetestStepCompleted(run, failure, 1, true);
  const drafted = saveReviewRetestDraft(tracked, failure, {
    status: "passed", note: "  已验证取消结果草稿  ", evidenceUrl: " HTTPS://evidence.example ",
  });
  const draft = { status: "passed", note: "已验证取消结果草稿", evidenceUrl: "https://evidence.example/" };
  expect(drafted.acceptanceResults).toEqual([{ ...failure, retestCompletedSteps: [1], retestDraft: draft }]);
  expect(saveReviewRetestDraft(drafted, drafted.acceptanceResults![0], {
    ...draft, status: "passed", note: " 已验证取消结果草稿 ",
  })).toBe(drafted);
  expect(buildReviewMarkdown(drafted)).toEqual(buildReviewMarkdown(tracked));
  expect(buildReviewAcceptanceIssuesMarkdown(drafted)).toEqual(buildReviewAcceptanceIssuesMarkdown(tracked));
  expect(buildWorkspaceRetestExecutionMarkdown([drafted], "all"))
    .toEqual(buildWorkspaceRetestExecutionMarkdown([tracked], "all"));

  const submitted = saveReviewAcceptance(drafted, drafted.acceptanceResults![0], "passed", draft.note, draft.evidenceUrl);
  expect(submitted.acceptanceResults?.[0]).toMatchObject({ status: "passed", note: draft.note, evidenceUrl: draft.evidenceUrl });
  expect(submitted.acceptanceResults?.[0]).not.toHaveProperty("retestDraft");
  expect(submitted.acceptanceResults?.[0].history?.at(-1)).toMatchObject({ status: "failed", retestCompletedSteps: [1] });
  expect(submitted.acceptanceResults?.[0].history?.at(-1)).not.toHaveProperty("retestDraft");
});

test("protects newer drafts from older saves, submissions and withdrawals", () => {
  const { run, failure } = retestReview();
  const drafted = saveReviewRetestDraft(run, failure, { status: "passed", note: "另一页的草稿" });
  const current = drafted.acceptanceResults![0];
  expect(saveReviewRetestDraft(drafted, failure, { status: "failed", note: "过期草稿" })).toBe(drafted);
  expect(saveReviewAcceptance(drafted, failure, "passed", "过期提交")).toBe(drafted);
  expect(setReviewAcceptanceRetestRequested(drafted, failure, false)).toBe(drafted);

  const reviewed = saveReviewRetestAdvice(drafted, failure, failure.retestAdvice!);
  expect(reviewed.acceptanceResults?.[0].retestDraft).toEqual(current.retestDraft);
  const repaired = saveReviewAcceptanceRepair(drafted, failure, "新的修复说明");
  expect(repaired.acceptanceResults?.[0].retestDraft).toEqual(current.retestDraft);
  expect(setReviewAcceptanceRetestRequested(drafted, current, false).acceptanceResults?.[0])
    .not.toHaveProperty("retestDraft");
});

test("rejects evidence that is invalid for a draft and ignores drafts for ineligible attempts", () => {
  const { run, failure } = retestReview();
  expect(() => saveReviewRetestDraft(run, failure, { status: "passed", note: "", evidenceUrl: "javascript:alert(1)" }))
    .toThrow(ReviewAcceptanceEvidenceError);
  expect(saveReviewRetestDraft(run, failure, { status: "pending", note: " ", evidenceUrl: "https://evidence.example" })
    .acceptanceResults?.[0].retestDraft).toEqual({ status: "pending", note: "" });

  for (const ineligible of [
    { ...run, archived: true },
    { ...run, approvedAt: undefined },
    { ...run, acceptanceCompletedAt: "2026-12-01T09:30:00.000Z" },
    { ...run, acceptanceResults: [{ ...failure, retestRequestedAt: undefined }] },
  ]) {
    expect(saveReviewRetestDraft(ineligible, ineligible.acceptanceResults![0], { status: "passed", note: "" }))
      .toBe(ineligible);
  }
});
