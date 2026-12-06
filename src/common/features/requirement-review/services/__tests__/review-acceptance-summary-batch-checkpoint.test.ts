import { DEFAULT_REVIEW_MODELS, type RequirementReview } from "../../types";
import { getReviewAcceptanceSummaryTarget } from "../review-acceptance-summary";
import {
  captureSavedBatchSummary,
  matchesSavedBatchSummary,
  readAcceptanceSummaryBatchCheckpoint,
  writeAcceptanceSummaryBatchCheckpoint,
  type AcceptanceSummaryBatchCheckpoint,
} from "../review-acceptance-summary-batch-checkpoint";

const storageKey = "requirement-review.acceptance-summary-batch:v1";
const emptyCheckpoint = { items: [], savedSummaries: [] };

function completedTask(): RequirementReview {
  const model = DEFAULT_REVIEW_MODELS.reviewer;
  return {
    id: "A",
    title: "登录验收",
    brief: "登录原始需求",
    approvedAt: "2026-12-02T00:00:00.000Z",
    acceptanceCompletedAt: "2026-12-02T02:00:00.000Z",
    versions: [{
      draft: {
        summary: "核对登录",
        requirements: [{ id: "R1", title: "成功登录", rule: "登录后跳转", acceptance: "显示工作台" }],
        questions: [],
      },
      analyst: model,
      addressedIssues: [],
      review: { reviewer: model, issues: [] },
    }],
    acceptanceResults: [{ requirementId: "R1", status: "passed", note: "成功跳转", evidenceUrl: "https://evidence.example/one" }],
  };
}

function stoppedBatch() {
  const task = completedTask();
  const summary = { model: DEFAULT_REVIEW_MODELS.reviewer, text: "已确认登录成功。" };
  const target = getReviewAcceptanceSummaryTarget(task)!;
  const saved = captureSavedBatchSummary(target, summary);
  const checkpoint: AcceptanceSummaryBatchCheckpoint = {
    items: [
      { taskId: task.id, title: task.title, status: "saved" },
      { taskId: "B", title: "搜索验收", status: "failed" },
      { taskId: "C", title: "导出验收", status: "queued" },
      { taskId: "D", title: "明细验收", status: "skipped" },
    ],
    savedSummaries: [saved],
  };
  return { task: { ...task, acceptanceSummary: summary }, saved, checkpoint };
}

beforeEach(() => sessionStorage.clear());

test("restores a stopped batch in original order and persists only checkpoint fields", () => {
  const { checkpoint, task, saved } = stoppedBatch();
  const checkpointWithExtraFields = {
    apiKey: "sentinel-excluded",
    items: checkpoint.items.map((item) => ({ ...item, providerResponse: "sentinel-excluded" })),
    savedSummaries: [{ ...saved, debug: "sentinel-excluded" }],
  };
  expect(readAcceptanceSummaryBatchCheckpoint()).toEqual(emptyCheckpoint);
  writeAcceptanceSummaryBatchCheckpoint(checkpointWithExtraFields);
  expect(sessionStorage.getItem(storageKey)).not.toContain("sentinel-excluded");
  const restored = readAcceptanceSummaryBatchCheckpoint();
  expect(restored).toEqual(checkpoint);
  expect(matchesSavedBatchSummary(task, restored.savedSummaries[0])).toBe(true);
});

test("ignores incomplete and corrupt data without changing an earlier checkpoint when a batch is still running", () => {
  const { checkpoint, saved } = stoppedBatch();
  const running = { ...checkpoint, items: [{ taskId: "R", title: "在途任务", status: "running" as const }] };
  writeAcceptanceSummaryBatchCheckpoint(checkpoint);
  writeAcceptanceSummaryBatchCheckpoint({ ...running, savedSummaries: [] });
  expect(readAcceptanceSummaryBatchCheckpoint()).toEqual(checkpoint);

  const malformed = [
    "null",
    "{bad JSON",
    JSON.stringify({ items: checkpoint.items }),
    JSON.stringify({ ...checkpoint, items: [checkpoint.items[0], checkpoint.items[0]] }),
    JSON.stringify({ ...checkpoint, items: [{ ...checkpoint.items[0], status: "__proto__" }] }),
    JSON.stringify({ ...checkpoint, items: [{ ...checkpoint.items[0], title: 1 }] }),
    JSON.stringify(running),
    JSON.stringify({ ...checkpoint, savedSummaries: [{ ...saved, taskId: "C" }] }),
    JSON.stringify({ ...checkpoint, savedSummaries: [saved, saved] }),
    JSON.stringify({ ...checkpoint, savedSummaries: [{ ...saved, targetSignature: "" }] }),
  ];
  for (const value of malformed) {
    sessionStorage.setItem(storageKey, value);
    expect(readAcceptanceSummaryBatchCheckpoint()).toEqual(emptyCheckpoint);
  }
});

test("clears an empty batch and tolerates unavailable session storage", () => {
  const { checkpoint } = stoppedBatch();
  sessionStorage.setItem("other-item", "retained");
  writeAcceptanceSummaryBatchCheckpoint(checkpoint);
  writeAcceptanceSummaryBatchCheckpoint(emptyCheckpoint);
  expect(sessionStorage.getItem(storageKey)).toBeNull();
  expect(sessionStorage.getItem("other-item")).toBe("retained");
  const read = jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("storage disabled"); });
  const write = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("storage disabled"); });
  try {
    expect(readAcceptanceSummaryBatchCheckpoint()).toEqual(emptyCheckpoint);
    expect(() => writeAcceptanceSummaryBatchCheckpoint(checkpoint)).not.toThrow();
  } finally {
    read.mockRestore();
    write.mockRestore();
  }
});

test("matches the original completed input and exact summary without incorporating evidence links", () => {
  const { task, saved } = stoppedBatch();
  const summary = task.acceptanceSummary!;
  const result = task.acceptanceResults![0];
  expect(saved.targetSignature).not.toContain("evidence.example");
  expect(matchesSavedBatchSummary({
    ...task,
    acceptanceResults: [{ ...result, evidenceUrl: "https://evidence.example/two" }],
  }, saved)).toBe(true);
  for (const changed of [
    { ...task, archived: true },
    { ...task, acceptanceCompletedAt: undefined },
    { ...task, approvedAt: "2026-12-02T00:01:00.000Z" },
    { ...task, versions: [...task.versions, ...task.versions] },
    { ...task, title: "更改的标题" },
    { ...task, acceptanceResults: [{ ...result, note: "更改的记录" }] },
    { ...task, acceptanceSummary: { ...summary, text: "更改的摘要" } },
    { ...task, acceptanceSummary: { ...summary, model: { ...summary.model, viaRelay: true } } },
    { ...task, acceptanceSummary: undefined },
  ] satisfies RequirementReview[]) {
    expect(matchesSavedBatchSummary(changed, saved)).toBe(false);
  }
});
