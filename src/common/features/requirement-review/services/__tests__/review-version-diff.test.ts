import { DEFAULT_REVIEW_MODELS, type ReviewVersion } from "../../types";
import { compareReviewVersions } from "../review-version-diff";

function version(): ReviewVersion {
  return {
    analyst: DEFAULT_REVIEW_MODELS.analyst,
    addressedIssues: [],
    draft: {
      summary: "预约共享会议室",
      requirements: [
        { id: "R1", title: "可预约时长", rule: "最多 30 分钟", acceptance: "超过 30 分钟时提示" },
        { id: "R2", title: "取消预约", rule: "开始前可取消", acceptance: "取消后释放时段" },
      ],
      questions: [
        { id: "Q1", question: "最多预约多久？", blocking: true, answer: "60 分钟", status: "answered" },
        { id: "Q2", question: "支持重复预约吗？", blocking: false, answer: "", status: "pending" },
      ],
    },
    review: { reviewer: DEFAULT_REVIEW_MODELS.reviewer, issues: [] },
  };
}

test("compares the summary and only changed requirement fields in target order, followed by deletions", () => {
  const before = version();
  const after = version();
  after.draft.summary = "预约和提醒共享会议室";
  after.draft.requirements = [
    { id: "R3", title: "预约提醒", rule: "开始前提醒", acceptance: "提前 5 分钟收到提醒" },
    { ...after.draft.requirements[0], title: "单次预约时长", acceptance: "超过 30 分钟时拒绝预约" },
  ];

  expect(compareReviewVersions(before, after)).toEqual({
    summary: { label: "用户目标", before: "预约共享会议室", after: "预约和提醒共享会议室" },
    requirements: [
      { id: "R3", title: "预约提醒", kind: "added", fields: [
        { label: "标题", before: null, after: "预约提醒" },
        { label: "业务规则", before: null, after: "开始前提醒" },
        { label: "验收条件", before: null, after: "提前 5 分钟收到提醒" },
      ] },
      { id: "R1", title: "单次预约时长", kind: "changed", fields: [
        { label: "标题", before: "可预约时长", after: "单次预约时长" },
        { label: "验收条件", before: "超过 30 分钟时提示", after: "超过 30 分钟时拒绝预约" },
      ] },
      { id: "R2", title: "取消预约", kind: "removed", fields: [
        { label: "标题", before: "取消预约", after: null },
        { label: "业务规则", before: "开始前可取消", after: null },
        { label: "验收条件", before: "取消后释放时段", after: null },
      ] },
    ],
    questions: [],
  });
});

test("retains a clarification state change when the saved answer is identical", () => {
  const before = version();
  const after = version();
  after.draft.questions[0].status = "applied";

  expect(compareReviewVersions(before, after).questions).toEqual([{
    id: "Q1", title: "最多预约多久？", kind: "changed",
    fields: [{ label: "处理状态", before: "已保存 · 待应用", after: "已纳入草稿" }],
  }]);
});

test("matches questions by ID and distinguishes an unanswered question from a missing one", () => {
  const before = version();
  const after = version();
  after.draft.questions = [
    { id: "Q1", question: "最长的单次预约时长？", blocking: false, answer: "45 分钟", status: "applied" },
    { id: "Q3", question: "需要预约提醒吗？", blocking: true, answer: "", status: "pending" },
  ];

  expect(compareReviewVersions(before, after).questions).toEqual([
    { id: "Q1", title: "最长的单次预约时长？", kind: "changed", fields: [
      { label: "问题", before: "最多预约多久？", after: "最长的单次预约时长？" },
      { label: "类型", before: "关键问题", after: "补充问题" },
      { label: "用户答复", before: "60 分钟", after: "45 分钟" },
      { label: "处理状态", before: "已保存 · 待应用", after: "已纳入草稿" },
    ] },
    { id: "Q3", title: "需要预约提醒吗？", kind: "added", fields: [
      { label: "问题", before: null, after: "需要预约提醒吗？" },
      { label: "类型", before: null, after: "关键问题" },
      { label: "用户答复", before: null, after: "" },
      { label: "处理状态", before: null, after: "待回答" },
    ] },
    { id: "Q2", title: "支持重复预约吗？", kind: "removed", fields: [
      { label: "问题", before: "支持重复预约吗？", after: null },
      { label: "类型", before: "补充问题", after: null },
      { label: "用户答复", before: "", after: null },
      { label: "处理状态", before: "待回答", after: null },
    ] },
  ]);
});

test("ignores reordered rows and independent review results without changing either version", () => {
  const before = version();
  const after = version();
  after.draft.requirements.reverse();
  after.draft.questions.reverse();
  after.addressedIssues = [{
    id: "I1", requirementId: "R1", severity: "blocking", problem: "时长不明确", suggestion: "补充时长",
  }];
  after.review = { reviewer: DEFAULT_REVIEW_MODELS.reviewer, issues: [{
    id: "I1", requirementId: "R2", severity: "suggestion", problem: "提示可改进", suggestion: "补充入口",
  }] };
  const beforeSnapshot = JSON.stringify(before);
  const afterSnapshot = JSON.stringify(after);

  expect(compareReviewVersions(before, after)).toEqual({ summary: null, requirements: [], questions: [] });
  expect(JSON.stringify(before)).toBe(beforeSnapshot);
  expect(JSON.stringify(after)).toBe(afterSnapshot);
});
