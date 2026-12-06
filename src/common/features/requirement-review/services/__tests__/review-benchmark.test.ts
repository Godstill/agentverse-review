import { runReviewBenchmark } from "../review-benchmark";

jest.mock("@/core/config/ai", () => ({ AI_PROVIDER_CONFIG: {} }));
jest.mock("@/core/repositories/ai.client", () => ({ createAIServiceForProvider: jest.fn() }));

const cases = [
  { id: "A", title: "冲突", brief: "同时启用和禁用提醒", category: "conflict", expectedBlock: true, annotation: "黄金标注 A" },
  { id: "B", title: "明确", brief: "每次由用户主动开启提醒", category: "clean", expectedBlock: false, annotation: "黄金标注 B" },
  { id: "C", title: "缺失", brief: "满足条件后开启提醒", category: "missing", expectedBlock: true, annotation: "黄金标注 C" },
];

const draft = {
  summary: "配置提醒",
  requirements: [{ title: "提醒状态", rule: "按配置发送", acceptance: "可观察到提醒状态" }],
  questions: [],
};
const blockingIssue = { requirementId: "R1", severity: "blocking", problem: "规则互相冲突", suggestion: "请确认优先级" };
const usage = { inputTokens: 15, outputTokens: 5 };
const response = (value: unknown) => ({ text: JSON.stringify(value), usage });

test("compares the same approval rule on valid pairs, tracks requests and keeps gold labels out of prompts", async () => {
  const complete = jest.fn()
    .mockResolvedValueOnce(response({ ...draft, issues: [] }))
    .mockResolvedValueOnce(response(draft))
    .mockResolvedValueOnce(response({ issues: [blockingIssue] }))
    .mockResolvedValueOnce(response(draft))
    .mockResolvedValueOnce(response({ issues: [] }))
    .mockResolvedValueOnce(response({ ...draft, issues: [blockingIssue] }))
    .mockRejectedValueOnce(new Error("upstream private detail"))
    .mockResolvedValueOnce(response(draft))
    .mockResolvedValueOnce(response({ issues: [{ ...blockingIssue, requirementId: "unknown" }] }));

  const report = await runReviewBenchmark(cases, "same-model", complete);
  expect(report.dataset).toEqual({ caseCount: 3, pairedCases: 2 });
  expect(report.strategies.singleAgent).toMatchObject({
    blockingRecall: { count: 0, total: 1, rate: 0 }, falseBlockRate: { count: 1, total: 1, rate: 1 },
    requestErrors: 1, modelRequests: 3, usage: { inputTokens: 30, outputTokens: 10, measuredRequests: 2, complete: false },
  });
  expect(report.strategies.multiAgent).toMatchObject({
    blockingRecall: { count: 1, total: 1, rate: 1 }, falseBlockRate: { count: 0, total: 1, rate: 0 },
    invalidOutputs: 1, modelRequests: 6, usage: { inputTokens: 90, outputTokens: 30, measuredRequests: 6, complete: true },
  });
  expect(JSON.stringify(complete.mock.calls)).not.toMatch(/黄金标注|expectedBlock|annotation/);
  expect(JSON.stringify(report)).not.toContain("upstream private detail");
  expect(complete.mock.calls[3][0][0].content).toContain("产品需求分析员");
  expect(complete.mock.calls[5][0][0].content).toContain("然后自审");
});

test("rejects inconsistent case annotations before calling the model", async () => {
  const complete = jest.fn();
  await expect(runReviewBenchmark([{ ...cases[1], expectedBlock: true }], "same-model", complete)).rejects.toThrow("标注");
  await expect(runReviewBenchmark([
    { ...cases[0], pairId: "block-twice" }, { ...cases[2], pairId: "block-twice" },
  ], "same-model", complete)).rejects.toThrow("同一场景组");
  expect(complete).not.toHaveBeenCalled();
});

test("scores a boundary pair only when both strategies can be compared on both cases", async () => {
  const complete = jest.fn()
    .mockResolvedValueOnce(response({ ...draft, issues: [] }))
    .mockResolvedValueOnce(response(draft))
    .mockResolvedValueOnce(response({ issues: [blockingIssue] }))
    .mockResolvedValueOnce(response(draft))
    .mockResolvedValueOnce(response({ issues: [] }))
    .mockResolvedValueOnce(response({ ...draft, issues: [] }))
    .mockRejectedValueOnce(new Error("unavailable"))
    .mockResolvedValueOnce(response(draft))
    .mockResolvedValueOnce(response({ issues: [blockingIssue] }))
    .mockResolvedValueOnce(response(draft))
    .mockResolvedValueOnce(response({ issues: [] }))
    .mockResolvedValueOnce(response({ ...draft, issues: [] }));
  const report = await runReviewBenchmark([
    { ...cases[0], pairId: "P1" }, { ...cases[1], pairId: "P1" },
    { ...cases[2], pairId: "P2" }, { ...cases[1], id: "D", pairId: "P2" },
  ], "same-model", complete);

  expect(report.dataset.pairedCases).toBe(3);
  expect(report.scenarioPairs).toEqual({
    totalPairs: 2, comparedPairs: 1,
    singleAgent: { count: 0, total: 1, rate: 0 },
    multiAgent: { count: 1, total: 1, rate: 1 },
  });
  expect(JSON.stringify(complete.mock.calls)).not.toMatch(/pairId|P1|P2/);
});
