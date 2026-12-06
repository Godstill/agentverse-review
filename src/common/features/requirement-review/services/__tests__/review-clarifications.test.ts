import { deserializeReview, isVersionReadyForApproval, normalizeQuestions } from "../review-clarifications";
import { DEFAULT_REVIEW_MODELS, type ReviewVersion } from "../../types";

const version = (): ReviewVersion => ({
  analyst: DEFAULT_REVIEW_MODELS.analyst,
  addressedIssues: [],
  draft: { summary: "预约", requirements: [], questions: [] },
  review: { reviewer: DEFAULT_REVIEW_MODELS.reviewer, issues: [] },
});

test("models cannot erase, reopen or overwrite a user's answer", () => {
  const saved = [{ id: "Q1", question: "是否允许取消？", blocking: true, answer: "本期不允许取消", status: "applied" as const }];
  const result = normalizeQuestions([
    { id: "Q1", question: "是否允许取消？", blocking: false, answer: "允许", status: "pending" },
    { question: "是否允许取消?", blocking: true },
    { question: "管理员能否取消？", blocking: true },
  ], saved);
  expect(result).toEqual([...saved, {
    id: "Q2", question: "管理员能否取消？", blocking: true, answer: "", status: "pending",
  }]);
  expect(normalizeQuestions([], saved)).toEqual(saved);
  expect(result[0]).not.toBe(saved[0]);
  expect(() => normalizeQuestions([{ id: "Q1", question: "管理员能否取消？", blocking: true }], saved)).toThrow("更改了已有澄清问题 Q1");
});

test("new questions receive stable IDs and must specify whether they block delivery", () => {
  const first = normalizeQuestions([{ question: "开放时间？", blocking: true }]);
  expect(normalizeQuestions([{ question: "需要导出吗？", blocking: false }], first).map(({ id }) => id)).toEqual(["Q1", "Q2"]);
  expect(() => normalizeQuestions([{ question: "开放时间？" }])).toThrow("标记");
});

test("legacy text questions migrate without losing task history and revoke unsafe approval", () => {
  const first = version();
  const latest = version();
  const run = deserializeReview(JSON.stringify({
    id: "old-task", title: "旧任务", brief: "原始需求", approvedAt: "2026-11-18",
    versions: [
      { ...first, draft: { ...first.draft, questions: ["开放时间？"] } },
      { ...latest, draft: { ...latest.draft, questions: ["开放时间？", "是否支持取消？"] } },
    ],
  }))!;
  expect(run.versions).toHaveLength(2);
  expect(run.brief).toBe("原始需求");
  expect(run.versions[0].draft.questions[0].id).toBe(run.versions[1].draft.questions[0].id);
  expect(run.versions[1].draft.questions).toEqual([
    { id: "Q1", question: "开放时间？", blocking: true, answer: "", status: "pending" },
    { id: "Q2", question: "是否支持取消？", blocking: true, answer: "", status: "pending" },
  ]);
  expect(run.approvedAt).toBeUndefined();
});

test("refresh preserves applied decisions and valid approval", () => {
  const current = version();
  current.draft.questions = [{ id: "Q1", question: "开放时间？", blocking: true, answer: "08:00–20:00", status: "applied" }];
  const stored = { id: "new-task", title: "任务", brief: "说明", versions: [current], approvedAt: "2026-11-18" };
  expect(deserializeReview(JSON.stringify(stored))).toEqual(stored);
});

test("only pending supplementary questions may remain at approval", () => {
  const current = version();
  current.draft.questions = [{ id: "Q1", question: "导出美化？", blocking: false, answer: "", status: "pending" }];
  expect(isVersionReadyForApproval(current)).toBe(true);
  current.draft.questions[0] = { ...current.draft.questions[0], answer: "需要", status: "answered" };
  expect(isVersionReadyForApproval(current)).toBe(false);
  current.draft.questions[0] = { ...current.draft.questions[0], answer: "", status: "applied" };
  expect(isVersionReadyForApproval(current)).toBe(false);
});
