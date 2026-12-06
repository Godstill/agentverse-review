import { act, renderHook, waitFor } from "@testing-library/react";
import { useRequirementReview } from "../use-requirement-review";
import { analyzeAndSelfReviewRequirement, analyzeRequirement, generateAcceptanceCases, generateAcceptanceSummary, generateRetestAdvice, reviewDraft, reviseDraft } from "../../managers/review-model.manager";
import { generateId } from "@/common/lib/utils";
import { getAgentRelayConnection } from "@/core/stores/agent-relay.store";
import { DEFAULT_REVIEW_MODELS, type RequirementDraft, type RequirementReview, type ReviewIssue } from "../../types";
import { writeAcceptanceSummaryBatchCheckpoint } from "../../services/review-acceptance-summary-batch-checkpoint";
import { serializeReviewBackup } from "../../services/review-backup";
import { fetchInitialReviewJob, retryInitialReviewJob, submitInitialReviewJob } from "../../services/initial-review-job-client";
import type { InitialReviewJob } from "../../services/initial-review-job-contract";

jest.mock("@/common/lib/utils", () => ({ generateId: jest.fn() }));
jest.mock("@/core/config/local-agent-relay", () => ({ LOCAL_AGENT_RELAY_KEY: "local-server", localAgentRelay: { model: "gpt-6.1-sol" } }));
jest.mock("@/core/stores/agent-relay.store", () => ({
  getAgentRelayConnection: jest.fn(),
}));
jest.mock("../../managers/review-model.manager", () => ({
  analyzeAndSelfReviewRequirement: jest.fn(), analyzeRequirement: jest.fn(), generateAcceptanceCases: jest.fn(), generateAcceptanceSummary: jest.fn(), generateRetestAdvice: jest.fn(),
  reviewDraft: jest.fn(), reviseDraft: jest.fn(),
}));
jest.mock("../../services/review-document", () => ({
  ...jest.requireActual<typeof import("../../services/review-document")>("../../services/review-document"),
  exportApprovedReview: jest.fn(),
}));
jest.mock("../../services/initial-review-job-client", () => ({
  ...jest.requireActual<typeof import("../../services/initial-review-job-client")>("../../services/initial-review-job-client"),
  fetchInitialReviewJob: jest.fn(), retryInitialReviewJob: jest.fn(), submitInitialReviewJob: jest.fn(),
}));

const storageKey = "persisted_state:requirement-review.run:v1";
const workspaceKey = "persisted_state:requirement-review.workspace:v1";
const mockedSelfReview = jest.mocked(analyzeAndSelfReviewRequirement);
const mockedAnalyze = jest.mocked(analyzeRequirement);
const mockedRevise = jest.mocked(reviseDraft);
const mockedReview = jest.mocked(reviewDraft);
const mockedGenerateCases = jest.mocked(generateAcceptanceCases);
const mockedAcceptanceSummary = jest.mocked(generateAcceptanceSummary);
const mockedRetestAdvice = jest.mocked(generateRetestAdvice);
const mockedSubmitJob = jest.mocked(submitInitialReviewJob);
const mockedRetryJob = jest.mocked(retryInitialReviewJob);
const mockedFetchJob = jest.mocked(fetchInitialReviewJob);

function mockSavedLocalResponses(model = "gpt-6.1-sol") {
  jest.mocked(getAgentRelayConnection).mockReturnValue({
    model, apiKey: "local-server", baseUrl: window.location.origin + "/api/agent-relay", protocol: "responses",
  });
}

function seed(): RequirementReview {
  const run: RequirementReview = {
    id: "task", title: "图书馆预约", brief: "明确开放时间", versions: [{
      analyst: DEFAULT_REVIEW_MODELS.analyst,
      addressedIssues: [],
      draft: {
        summary: "预约", requirements: [{ id: "R1", title: "开放时间", rule: "等待确认", acceptance: "等待确认" }],
        questions: [{ id: "Q1", question: "开放时间？", blocking: true, answer: "", status: "pending" }],
      },
      review: { reviewer: DEFAULT_REVIEW_MODELS.reviewer, issues: [] },
    }],
  };
  localStorage.setItem(storageKey, JSON.stringify(run));
  return run;
}

function appliedDraft(): RequirementDraft {
  return {
    summary: "预约", requirements: [{ id: "R1", title: "开放时间", rule: "08:00–20:00", acceptance: "开放时间外拒绝预约" }],
    questions: [{ id: "Q1", question: "开放时间？", blocking: true, answer: "08:00–20:00", status: "applied" }],
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  jest.resetAllMocks();
  jest.mocked(generateId).mockReturnValueOnce("new-task-a").mockReturnValueOnce("new-task-b");
  jest.mocked(getAgentRelayConnection).mockReturnValue({
    model: "gpt-6.1-sol", apiKey: "test-key", baseUrl: "https://relay.example/v1", protocol: "responses",
  });
  mockedAnalyze.mockImplementation(async () => ({ ...appliedDraft(), questions: [] }));
  mockedReview.mockResolvedValue([]);
});

test("a clean model review cannot approve a task with unanswered critical questions", () => {
  seed();
  const { result } = renderHook(useRequirementReview);
  expect(result.current.unansweredBlockingCount).toBe(1);
  expect(result.current.canApprove).toBe(false);
  act(() => result.current.approve());
  expect(result.current.run?.approvedAt).toBeUndefined();
});

test("submits one backend job, aborts an old poll on unmount, and resumes by job ID after reload", async () => {
  mockSavedLocalResponses();
  const jobId = "backend-job-id";
  mockedSubmitJob.mockResolvedValueOnce({ id: jobId, status: "queued" });
  let finishDetachedPoll!: (value: InitialReviewJob) => void;
  mockedFetchJob.mockReturnValueOnce(new Promise((resolve) => { finishDetachedPoll = resolve; }));
  const first = renderHook(useRequirementReview);
  act(() => first.result.current.start("图书馆预约", "明确开放时间", "self-review"));
  await waitFor(() => expect(mockedFetchJob).toHaveBeenCalledTimes(1));
  expect(first.result.current.run).toMatchObject({ id: "new-task-a", initialReviewJobId: jobId, versions: [] });
  expect(first.result.current.step).toBe("waiting-initial-review-job");
  expect(mockedSubmitJob).toHaveBeenCalledWith({ title: "图书馆预约", brief: "明确开放时间", mode: "self-review" }, "new-task-a");

  first.unmount();
  expect(mockedFetchJob.mock.calls[0][1].aborted).toBe(true);
  const version = {
    draft: { ...appliedDraft(), questions: [] }, analyst: DEFAULT_REVIEW_MODELS.analyst, addressedIssues: [],
    review: { reviewer: DEFAULT_REVIEW_MODELS.analyst, issues: [] },
  };
  mockedFetchJob.mockResolvedValueOnce({ id: jobId, status: "succeeded", version });
  const restored = renderHook(useRequirementReview);
  await waitFor(() => expect(restored.result.current.canApprove).toBe(true));
  await act(async () => { finishDetachedPoll({ id: jobId, status: "failed", error: "过期响应" }); });
  expect(restored.result.current.error).toBeUndefined();
  expect(restored.result.current.run).toMatchObject({ id: "new-task-a", initialReviewMode: "self-review", initialReviewJobId: jobId, versions: [version] });
  expect(mockedSubmitJob).toHaveBeenCalledTimes(1);
  expect(mockedFetchJob).toHaveBeenLastCalledWith(jobId, expect.any(AbortSignal));
  expect(mockedAnalyze).not.toHaveBeenCalled();
  expect(mockedSelfReview).not.toHaveBeenCalled();
  expect(mockedReview).not.toHaveBeenCalled();
});

test("persists the submission key before the POST and reuses it after a lost response and reload", async () => {
  mockSavedLocalResponses();
  mockedSubmitJob.mockImplementationOnce(async () => {
    expect(JSON.parse(localStorage.getItem(workspaceKey)!)).toMatchObject({
      activeRunId: "new-task-a", runs: [{ id: "new-task-a", initialReviewSubmissionKey: "new-task-a" }],
    });
    throw new Error("响应丢失");
  });
  const first = renderHook(useRequirementReview);
  act(() => first.result.current.start("图书馆预约", "明确开放时间", "self-review"));
  await waitFor(() => expect(first.result.current.error).toBe("响应丢失"));
  first.unmount();

  // A browser-side configuration change cannot downgrade an uncertain backend submission to a new model call.
  jest.mocked(getAgentRelayConnection).mockReturnValue(null);
  mockedSubmitJob.mockResolvedValueOnce(undefined);
  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.run).toMatchObject({ id: "new-task-a", initialReviewSubmissionKey: "new-task-a" });
  act(() => restored.result.current.start("图书馆预约", "明确开放时间"));
  await waitFor(() => expect(restored.result.current.error).toContain("等待确认提交"));
  expect(mockedAnalyze).not.toHaveBeenCalled();
  expect(mockedSelfReview).not.toHaveBeenCalled();

  mockedSubmitJob.mockResolvedValueOnce({ id: "accepted-on-first-post", status: "queued" });
  mockedFetchJob.mockResolvedValueOnce({ id: "accepted-on-first-post", status: "running", stage: "self-reviewing" });
  act(() => restored.result.current.start("图书馆预约", "明确开放时间"));
  await waitFor(() => expect(restored.result.current.step).toBe("self-reviewing"));
  expect(restored.result.current.run).toMatchObject({ id: "new-task-a", initialReviewJobId: "accepted-on-first-post" });
  expect(restored.result.current.run?.initialReviewSubmissionKey).toBeUndefined();
  expect(mockedSubmitJob.mock.calls).toEqual(Array.from({ length: 3 }, () => [
    { title: "图书馆预约", brief: "明确开放时间", mode: "self-review" }, "new-task-a",
  ]));
});

test("retries a confirmed backend failure by the same job ID after queries recover", async () => {
  mockSavedLocalResponses();
  const originalTask = { id: "pending", title: "图书馆预约", brief: "明确开放时间", versions: [], initialReviewJobId: "first-job" };
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: originalTask.id, runs: [originalTask] }));
  mockedFetchJob.mockRejectedValueOnce(new Error("暂时查不到"));
  const { result } = renderHook(useRequirementReview);
  await waitFor(() => expect(result.current.retryInitialReviewQuery).toBeDefined());
  act(() => result.current.start(originalTask.title, originalTask.brief));
  expect(mockedSubmitJob).not.toHaveBeenCalled();
  expect(mockedRetryJob).not.toHaveBeenCalled();

  mockedFetchJob.mockResolvedValueOnce({ id: "first-job", status: "failed", error: "模型超时" });
  act(() => result.current.retryInitialReviewQuery?.());
  await waitFor(() => expect(result.current.error).toBe("模型超时"));
  expect(result.current.retryInitialReviewQuery).toBeUndefined();

  mockedRetryJob.mockResolvedValueOnce({ id: "first-job", status: "queued" });
  const version = {
    draft: { ...appliedDraft(), questions: [] }, analyst: DEFAULT_REVIEW_MODELS.analyst, addressedIssues: [],
    review: { reviewer: DEFAULT_REVIEW_MODELS.reviewer, issues: [] },
  };
  mockedFetchJob.mockResolvedValueOnce({ id: "first-job", status: "succeeded", version });
  act(() => result.current.start(originalTask.title, originalTask.brief));
  await waitFor(() => expect(result.current.canApprove).toBe(true));
  expect(result.current.run).toMatchObject({ ...originalTask, versions: [version] });
  expect(result.current.tasks).toHaveLength(1);
  expect(mockedSubmitJob).not.toHaveBeenCalled();
  expect(mockedRetryJob).toHaveBeenCalledTimes(1);
  expect(mockedRetryJob).toHaveBeenCalledWith("first-job");
  expect(mockedFetchJob).toHaveBeenLastCalledWith("first-job", expect.any(AbortSignal));
});

test("keeps browser review available when the saved relay has no backend task API", async () => {
  mockSavedLocalResponses();
  mockedSubmitJob.mockResolvedValueOnce(undefined);
  const { result } = renderHook(useRequirementReview);
  act(() => result.current.start("图书馆预约", "明确开放时间"));
  await waitFor(() => expect(result.current.canApprove).toBe(true));
  expect(result.current.run?.initialReviewJobId).toBeUndefined();
  expect(mockedAnalyze).toHaveBeenCalledTimes(1);
  expect(mockedReview).toHaveBeenCalledTimes(1);
  expect(mockedFetchJob).not.toHaveBeenCalled();
});

test("keeps a model override on the browser path instead of using the backend's saved model", async () => {
  mockSavedLocalResponses("manually-selected-model");
  const { result } = renderHook(useRequirementReview);
  act(() => result.current.start("图书馆预约", "明确开放时间"));
  await waitFor(() => expect(result.current.canApprove).toBe(true));
  expect(result.current.latest?.analyst.model).toBe("manually-selected-model");
  expect(mockedSubmitJob).not.toHaveBeenCalled();
});

test("archives and restores a task without losing its saved versions or decisions", () => {
  const task = seed();
  task.versions.push({ ...task.versions[0], draft: appliedDraft() });
  task.approvedAt = "2026-11-22T00:00:00.000Z";
  localStorage.setItem(storageKey, JSON.stringify(task));
  const first = renderHook(useRequirementReview);
  expect(first.result.current.visibleTasks.map(({ id }) => id)).toEqual([task.id]);
  act(() => first.result.current.setTaskArchived(true));
  expect(first.result.current.showArchived).toBe(true);
  act(() => first.result.current.setShowArchived(false));
  expect(first.result.current.visibleTasks).toEqual([]);
  first.unmount();

  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.run).toEqual({ ...task, archived: true });
  expect(restored.result.current.archivedTaskCount).toBe(1);
  expect(restored.result.current.showArchived).toBe(true);
  act(() => restored.result.current.setTaskArchived(false));
  expect(restored.result.current.showArchived).toBe(false);
  expect(restored.result.current.run).toEqual({ ...task, archived: false });
  expect(restored.result.current.visibleTasks.map(({ id }) => id)).toEqual([task.id]);
});

test("archived drafts cannot be changed or confirmed until restored", () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [{ ...task, archived: true }] }));
  const { result } = renderHook(useRequirementReview);
  act(() => {
    result.current.saveQuestionAnswer("Q1", "改成全天开放");
    result.current.approve();
  });
  expect(result.current.run).toEqual({ ...task, archived: true });
  expect(result.current.canApprove).toBe(false);
  act(() => result.current.setTaskArchived(false));
  expect(result.current.canApprove).toBe(true);
  act(() => result.current.approve());
  expect(result.current.run?.approvedAt).toEqual(expect.any(String));
});

function backupFile(text: string): File {
  return Object.assign(new File([text], "tasks.json", { type: "application/json" }), {
    text: async () => text,
  });
}

test("acceptance results require confirmation, persist after reload, and stay read-only when archived", () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  localStorage.setItem(storageKey, JSON.stringify(task));
  const first = renderHook(useRequirementReview);
  expect(first.result.current.acceptanceItems).toEqual([]);
  act(() => { expect(first.result.current.saveAcceptance("R1", "passed", "")).toBe(false); });

  act(() => first.result.current.approve());
  expect(first.result.current.acceptanceCounts).toEqual({ pending: 1, passed: 0, failed: 0 });
  act(() => { expect(first.result.current.saveAcceptance("R99", "passed", "")).toBe(false); });
  act(() => { expect(first.result.current.saveAcceptance("R1", "failed", " 刷新后未恢复时段 ")).toBe(true); });
  const approval = first.result.current.run?.approvedAt;
  first.unmount();

  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.acceptanceCounts).toEqual({ pending: 0, passed: 0, failed: 1 });
  expect(restored.result.current.acceptanceItems[0]).toMatchObject({ status: "failed", note: "刷新后未恢复时段" });
  expect(restored.result.current.run?.approvedAt).toBe(approval);
  expect(restored.result.current.run?.versions).toEqual(task.versions);
  act(() => restored.result.current.setTaskArchived(true));
  act(() => { expect(restored.result.current.saveAcceptance("R1", "passed", "")).toBe(false); });
  expect(restored.result.current.acceptanceCounts.failed).toBe(1);
  act(() => restored.result.current.setTaskArchived(false));
  act(() => { expect(restored.result.current.saveAcceptance("R1", "passed", " 修正后已验证 ")).toBe(true); });
  act(() => { expect(restored.result.current.saveAcceptance("R1", "passed", "修正后已验证")).toBe(false); });
  act(() => { expect(restored.result.current.saveAcceptance("R1", "pending", "")).toBe(true); });
  restored.unmount();

  const retested = renderHook(useRequirementReview);
  expect(retested.result.current.acceptanceCounts).toEqual({ pending: 1, passed: 0, failed: 0 });
  expect(retested.result.current.acceptanceItems[0]).toMatchObject({
    status: "pending",
    note: "",
    recordedAt: expect.any(String),
    history: [
      { status: "failed", note: "刷新后未恢复时段", recordedAt: expect.any(String) },
      { status: "passed", note: "修正后已验证", recordedAt: expect.any(String) },
    ],
  });
});

test("saves evidence with its own acceptance attempt and keeps it in retest history", () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-11-29T00:00:00.000Z";
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [task] }));
  const first = renderHook(useRequirementReview);
  const failureUrl = "https://reports.example/failed";
  const retestUrl = "https://reports.example/passed";

  act(() => { expect(first.result.current.saveAcceptance("R1", "failed", "实际可预约")).toBe(true); });
  act(() => {
    expect(first.result.current.saveAcceptance("R1", "failed", "实际可预约", " HTTPS://REPORTS.EXAMPLE/failed ")).toBe(true);
  });
  expect(first.result.current.acceptanceItems[0].evidenceUrl).toBe(failureUrl);
  act(() => {
    expect(first.result.current.saveAcceptance("R1", "failed", "实际可预约", failureUrl)).toBe(false);
    expect(first.result.current.setAcceptanceRetestRequested("R1", true)).toBe(true);
  });
  act(() => { expect(first.result.current.saveAcceptance("R1", "passed", "已拒绝预约", retestUrl)).toBe(true); });
  first.unmount();

  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.acceptanceItems[0]).toMatchObject({
    status: "passed", evidenceUrl: retestUrl,
    history: [{ status: "failed" }, { status: "failed", evidenceUrl: failureUrl }],
  });
  act(() => { expect(restored.result.current.saveAcceptance("R1", "pending", "", retestUrl)).toBe(true); });
  expect(restored.result.current.acceptanceItems[0]).not.toHaveProperty("evidenceUrl");
  expect(restored.result.current.acceptanceItems[0].history?.at(-1)).toMatchObject({ status: "passed", evidenceUrl: retestUrl });
});

test("rejects unsafe evidence and refuses to save an attempt after a different tab has handed it off", () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-11-29T00:00:00.000Z";
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [task] }));
  const first = renderHook(useRequirementReview);

  for (const link of ["javascript:alert(1)", "//reports.example/path", "https://a:b@reports.example/", "https:///reports.example"]) {
    act(() => { expect(first.result.current.saveAcceptance("R1", "passed", "通过", link)).toBe(false); });
    expect(first.result.current.error).toMatch(/证据链接须为完整的 HTTP 或 HTTPS 地址/);
    expect(first.result.current.acceptanceItems[0].status).toBe("pending");
  }
  act(() => { expect(first.result.current.saveAcceptance("R1", "failed", "未通过", "https://reports.example/fail")).toBe(true); });
  const second = renderHook(useRequirementReview);
  act(() => { expect(second.result.current.setAcceptanceRetestRequested("R1", true)).toBe(true); });
  act(() => { expect(first.result.current.saveAcceptance("R1", "passed", "过期尝试", "https://reports.example/stale")).toBe(false); });
  const saved = JSON.parse(localStorage.getItem(workspaceKey)!);
  expect(saved.runs[0].acceptanceResults).toMatchObject([
    { status: "failed", evidenceUrl: "https://reports.example/fail", retestRequestedAt: expect.any(String) },
  ]);
});

test("saves a repair with the current failure and carries it into retest history", () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-11-24T00:00:00.000Z";
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [task] }));
  const first = renderHook(useRequirementReview);
  act(() => { expect(first.result.current.saveAcceptanceRepair("R1", "处理边界")).toBe(false); });
  act(() => first.result.current.saveAcceptance("R1", "failed", "过早开放"));
  const failure = first.result.current.run!.acceptanceResults![0];
  act(() => { expect(first.result.current.saveAcceptanceRepair("R1", " 补上时段校验\n以服务端结果为准 ")).toBe(true); });
  expect(first.result.current.run?.acceptanceResults).toEqual([
    { ...failure, repairNote: "补上时段校验\n以服务端结果为准" },
  ]);
  expect(first.result.current.acceptanceCounts.failed).toBe(1);
  expect(first.result.current.canCompleteAcceptance).toBe(false);
  act(() => { expect(first.result.current.saveAcceptanceRepair("R1", "补上时段校验\n以服务端结果为准")).toBe(false); });
  act(() => { expect(first.result.current.saveAcceptanceRepair("R1", "  ")).toBe(true); });
  expect(first.result.current.run?.acceptanceResults).toEqual([failure]);
  act(() => { expect(first.result.current.saveAcceptanceRepair("R1", "恢复时段检查")).toBe(true); });
  first.unmount();

  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.acceptanceItems[0].repairNote).toBe("恢复时段检查");
  act(() => restored.result.current.setTaskArchived(true));
  act(() => { expect(restored.result.current.saveAcceptanceRepair("R1", "修改已归档说明")).toBe(false); });
  act(() => restored.result.current.setTaskArchived(false));
  act(() => restored.result.current.saveAcceptance("R1", "passed", "复测通过"));
  expect(restored.result.current.acceptanceItems[0]).toMatchObject({
    status: "passed",
    history: [{ status: "failed", note: "过早开放", repairNote: "恢复时段检查", recordedAt: failure.recordedAt }],
  });
  expect(restored.result.current.acceptanceItems[0].repairNote).toBeUndefined();
  act(() => { expect(restored.result.current.saveAcceptanceRepair("R1", "修改旧说明")).toBe(false); });
});

test("writes the repair and handoff together, and keeps both unchanged if the workspace write fails", () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-12-01T00:00:00.000Z";
  const failure = {
    requirementId: "R1", status: "failed" as const, note: "开放前仍可预约",
    recordedAt: "2026-12-01T01:00:00.000Z", evidenceUrl: "https://reports.example/failure",
    history: [{ status: "failed" as const, note: "之前发现边界问题" }],
  };
  task.acceptanceResults = [failure];
  const original = JSON.stringify({ activeRunId: task.id, runs: [task] });
  localStorage.setItem(workspaceKey, original);
  const { result } = renderHook(useRequirementReview);
  const write = jest.spyOn(Storage.prototype, "setItem");
  try {
    write.mockImplementationOnce(() => { throw new Error("storage is full"); });
    act(() => { expect(result.current.saveAcceptanceRepairAndHandoff("R1", "先校验时段")).toBe(false); });
    expect(result.current.error).toMatch(/无法保存验收记录/);
    expect(result.current.repairQueue).toHaveLength(1);
    expect(result.current.retestQueue).toEqual([]);
    expect(localStorage.getItem(workspaceKey)).toBe(original);
    expect(result.current.run?.acceptanceResults).toEqual([failure]);

    write.mockClear();
    act(() => { expect(result.current.saveAcceptanceRepairAndHandoff("R1", " 先校验时段 ")).toBe(true); });
    const workspaceWrites = write.mock.calls.filter(([key]) => key === workspaceKey);
    expect(workspaceWrites).toHaveLength(1);
    const saved = JSON.parse(workspaceWrites[0][1]).runs[0].acceptanceResults;
    expect(saved).toEqual([{ ...failure, repairNote: "先校验时段", retestRequestedAt: expect.any(String) }]);
    expect(result.current.repairQueue).toEqual([]);
    expect(result.current.retestQueue).toMatchObject([{ requirementId: "R1", queuedAt: saved[0].retestRequestedAt }]);
    expect(result.current.error).toBeUndefined();
  } finally {
    write.mockRestore();
  }
});

test("rejects a combined handoff if another tab changes the repair before it is saved", () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-12-01T00:00:00.000Z";
  const failure = { requirementId: "R1", status: "failed" as const, note: "开放前仍可预约" };
  task.acceptanceResults = [failure];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [task] }));
  const { result } = renderHook(useRequirementReview);

  const latest = { ...task, acceptanceResults: [{ ...failure, repairNote: "另一标签页保存的修复说明" }] };
  const updated = JSON.stringify({ activeRunId: task.id, runs: [latest] });
  localStorage.setItem(workspaceKey, updated);
  act(() => { expect(result.current.saveAcceptanceRepairAndHandoff("R1", "之前填写的说明")).toBe(false); });
  expect(result.current.error).toMatch(/验收记录已变更/);
  expect(localStorage.getItem(workspaceKey)).toBe(updated);
});

function seedRepairBatch() {
  const first = seed();
  first.versions[0].draft = appliedDraft();
  first.approvedAt = "2026-12-01T00:00:00.000Z";
  first.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "可提前预约" }];
  const second = { ...first, id: "task-two", title: "预约取消" };
  const workspace = { activeRunId: first.id, runs: [first, second] };
  localStorage.setItem(workspaceKey, JSON.stringify(workspace));
  return { first, second, workspace };
}

test("commits selected repairs across tasks in one workspace write and retains selection on a storage error", () => {
  const { first, second, workspace } = seedRepairBatch();
  const { result } = renderHook(useRequirementReview);
  act(() => {
    result.current.toggleRepairSelection(first.id, "R1");
    result.current.toggleRepairSelection(second.id, "R1");
  });
  expect(result.current.selectedRepairItems).toEqual([
    { taskId: first.id, requirementId: "R1" }, { taskId: second.id, requirementId: "R1" },
  ]);
  const write = jest.spyOn(Storage.prototype, "setItem");
  try {
    write.mockImplementationOnce(() => { throw new Error("storage is full"); });
    act(() => { expect(result.current.handoffSelectedRepairs()).toBe(false); });
    expect(result.current.repairHandoffError).toMatch(/无法保存批量交接/);
    expect(result.current.selectedRepairItems).toHaveLength(2);
    expect(localStorage.getItem(workspaceKey)).toBe(JSON.stringify(workspace));

    write.mockClear();
    act(() => { expect(result.current.handoffSelectedRepairs()).toBe(true); });
    const workspaceWrites = write.mock.calls.filter(([key]) => key === workspaceKey);
    expect(workspaceWrites).toHaveLength(1);
    expect(result.current.retestQueue).toHaveLength(2);
    expect(result.current.repairQueue).toEqual([]);
    expect(result.current.selectedRepairItems).toEqual([]);
    expect(result.current.repairHandoffError).toBeUndefined();
    expect(result.current.run?.id).toBe(first.id);
  } finally {
    write.mockRestore();
  }
});

test("leaves the entire repair batch unchanged if a selected record changed in storage before submit", () => {
  const { first, second, workspace } = seedRepairBatch();
  const { result } = renderHook(useRequirementReview);
  act(() => {
    result.current.toggleRepairSelection(first.id, "R1");
    result.current.toggleRepairSelection(second.id, "R1");
  });
  const changed = JSON.stringify({ ...workspace, runs: [first, { ...second, archived: true }] });
  localStorage.setItem(workspaceKey, changed);

  act(() => { expect(result.current.handoffSelectedRepairs()).toBe(false); });
  expect(result.current.repairHandoffError).toMatch(/所选验收记录已变更/);
  expect(result.current.selectedRepairItems).toEqual([]);
  expect(localStorage.getItem(workspaceKey)).toBe(changed);
});

test("drops selection on cross-tab archive and keeps the restored item unselected", () => {
  const { first, second, workspace } = seedRepairBatch();
  const { result } = renderHook(useRequirementReview);
  act(() => {
    result.current.toggleRepairSelection(first.id, "R1");
    result.current.toggleRepairSelection(second.id, "R1");
  });
  for (const runs of [[first, { ...second, archived: true }], workspace.runs]) {
    const newValue = JSON.stringify({ ...workspace, runs });
    localStorage.setItem(workspaceKey, newValue);
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: workspaceKey, newValue })));
    expect(result.current.selectedRepairItems).toEqual([{ taskId: first.id, requirementId: "R1" }]);
  }
  expect(result.current.repairQueue).toHaveLength(2);
});

function seedRetestBatch() {
  const { first, second, workspace } = seedRepairBatch();
  const runs = [first, second].map((run, index) => ({
    ...run,
    acceptanceResults: [{ ...run.acceptanceResults![0], note: `失败 ${index + 1}`, retestRequestedAt: "2026-12-01T01:00:00.000Z" }],
  }));
  const handedOff = { ...workspace, runs };
  localStorage.setItem(workspaceKey, JSON.stringify(handedOff));
  return { first, second, workspace: handedOff };
}

test("clears retest choices when changing queue filters and keeps repair choices", () => {
  const { first, second, workspace } = seedRetestBatch();
  const [handedOff, needsAdvice] = workspace.runs;
  const withAdvice = {
    ...handedOff,
    acceptanceResults: [{
      ...handedOff.acceptanceResults[0],
      retestAdvice: { model: DEFAULT_REVIEW_MODELS.reviewer, steps: ["尝试预约"], expected: "拒绝预约" },
    }],
  };
  const needsRepair = { ...first, id: "needs-repair" };
  localStorage.setItem(workspaceKey, JSON.stringify({ ...workspace, runs: [withAdvice, needsAdvice, needsRepair] }));
  const { result } = renderHook(useRequirementReview);
  expect(result.current.retestQueueTotal).toBe(2);
  act(() => {
    result.current.toggleRetestSelection(second.id, "R1");
    result.current.toggleRepairSelection(needsRepair.id, "R1");
  });
  expect(result.current.selectedRetestItems).toEqual([{ taskId: second.id, requirementId: "R1" }]);

  act(() => result.current.setRetestQueueFilter("incomplete"));
  expect(result.current.retestQueue.map(({ taskId }) => taskId)).toEqual([first.id]);
  expect(result.current.retestQueueTotal).toBe(2);
  expect(result.current.selectedRetestItems).toEqual([]);
  expect(result.current.selectedRepairItems).toEqual([{ taskId: needsRepair.id, requirementId: "R1" }]);
  act(() => {
    result.current.toggleRetestSelection(second.id, "R1");
    result.current.generateSelectedRetestAdvice();
  });
  expect(result.current.selectedRetestItems).toEqual([]);
  expect(mockedRetestAdvice).not.toHaveBeenCalled();

  act(() => result.current.setRetestQueueFilter("needs-advice"));
  expect(result.current.retestQueue.map(({ taskId }) => taskId)).toEqual([second.id]);
  expect(result.current.selectedRetestItems).toEqual([]);
});

test("restores a retest draft after revisiting the task and consumes it only when saving the actual result", () => {
  const { first, second } = seedRetestBatch();
  const draft = { status: "passed" as const, note: "已拒绝预约", evidenceUrl: "https://reports.example/retest" };
  const initial = renderHook(useRequirementReview);
  act(() => { expect(initial.result.current.saveAcceptanceRetestDraft("R1", draft)).toBe(true); });
  expect(initial.result.current.acceptanceItems[0]).toMatchObject({ status: "failed", note: "失败 1", retestDraft: draft });
  expect(initial.result.current.retestQueue).toHaveLength(2);
  act(() => initial.result.current.selectTask(second.id));
  expect(initial.result.current.acceptanceItems[0].retestDraft).toBeUndefined();
  initial.unmount();

  const restored = renderHook(useRequirementReview);
  act(() => restored.result.current.selectTask(first.id));
  expect(restored.result.current.acceptanceItems[0].retestDraft).toEqual(draft);
  act(() => { expect(restored.result.current.saveAcceptance("R1", draft.status, draft.note, draft.evidenceUrl)).toBe(true); });
  expect(restored.result.current.acceptanceItems[0]).toMatchObject({
    status: "passed", note: draft.note, evidenceUrl: draft.evidenceUrl,
    history: [{ status: "failed", note: "失败 1" }],
  });
  expect(restored.result.current.acceptanceItems[0].retestDraft).toBeUndefined();
  expect(restored.result.current.acceptanceItems[0].history?.[0]).not.toHaveProperty("retestDraft");
  expect(restored.result.current.retestQueue.map(({ taskId }) => taskId)).toEqual([second.id]);
});

test("preserves a newer draft when an older tab tries to overwrite, submit or withdraw it", () => {
  const { workspace } = seedRetestBatch();
  const { result } = renderHook(useRequirementReview);
  const [active, other] = workspace.runs;
  const latest = JSON.stringify({ ...workspace, runs: [{ ...active, acceptanceResults: [{
    ...active.acceptanceResults[0], retestDraft: { status: "failed", note: "另一标签页保存的结果" },
  }] }, other] });
  localStorage.setItem(workspaceKey, latest);

  act(() => {
    expect(result.current.saveAcceptanceRetestDraft("R1", { status: "passed", note: "过期草稿" })).toBe(false);
    expect(result.current.saveAcceptance("R1", "passed", "过期结果")).toBe(false);
    expect(result.current.setAcceptanceRetestRequested("R1", false)).toBe(false);
  });
  expect(result.current.error).toMatch(/复测记录或草稿已变更/);
  expect(localStorage.getItem(workspaceKey)).toBe(latest);
});

function seedRetestDraftBatch() {
  const { first, second, workspace } = seedRetestBatch();
  const drafts = [{ status: "passed" as const, note: "按规则拒绝预约" }, { status: "failed" as const, note: "仍可预约" }];
  const runs = workspace.runs.map((run, index) => ({
    ...run, acceptanceResults: [{ ...run.acceptanceResults[0], retestDraft: drafts[index] }],
  }));
  const drafted = { ...workspace, runs };
  localStorage.setItem(workspaceKey, JSON.stringify(drafted));
  return { first, second, workspace: drafted };
}

test("saves selected retest drafts across tasks in one workspace write", () => {
  const { first, second, workspace } = seedRetestDraftBatch();
  const { result } = renderHook(useRequirementReview);
  act(() => result.current.setRetestQueueFilter("drafts"));
  act(() => {
    result.current.toggleRetestDraftSelection(first.id, "R1");
    result.current.toggleRetestDraftSelection(second.id, "R1");
  });
  expect(result.current.selectedRetestDraftItems).toHaveLength(2);
  const write = jest.spyOn(Storage.prototype, "setItem");
  try {
    act(() => { expect(result.current.saveSelectedRetestDrafts()).toBe(true); });
    const writes = write.mock.calls.filter(([key]) => key === workspaceKey);
    expect(writes).toHaveLength(1);
    const saved = JSON.parse(writes[0][1]);
    expect(saved.activeRunId).toBe(first.id);
    expect(saved.runs.map((run: RequirementReview, index: number) => {
      const record = run.acceptanceResults![0];
      expect(record.retestDraft).toBeUndefined();
      expect(record.history?.[0]).toMatchObject({ status: "failed", note: workspace.runs[index].acceptanceResults[0].note });
      return record.status;
    })).toEqual(["passed", "failed"]);
    expect(result.current.selectedRetestDraftItems).toEqual([]);
    expect(result.current.repairQueue.map(({ taskId }) => taskId)).toEqual([second.id]);
  } finally {
    write.mockRestore();
  }
});

test("aborts the full batch if a selected retest draft changed in storage", () => {
  const { first, second, workspace } = seedRetestDraftBatch();
  const { result } = renderHook(useRequirementReview);
  act(() => result.current.setRetestQueueFilter("drafts"));
  act(() => {
    result.current.toggleRetestDraftSelection(first.id, "R1");
    result.current.toggleRetestDraftSelection(second.id, "R1");
  });
  const [accepted, stale] = workspace.runs;
  const current = stale.acceptanceResults[0];
  const latest = JSON.stringify({ ...workspace, runs: [accepted, {
    ...stale, acceptanceResults: [{ ...current, retestDraft: { ...current.retestDraft, note: "另一标签页更新的草稿" } }],
  }] });
  localStorage.setItem(workspaceKey, latest);
  act(() => { expect(result.current.saveSelectedRetestDrafts()).toBe(false); });
  expect(result.current.retestDraftBatchError).toMatch(/所选复测记录或草稿已变更/);
  expect(result.current.selectedRetestDraftItems).toEqual([]);
  expect(localStorage.getItem(workspaceKey)).toBe(latest);
});

test("generates selected retest advice serially, saves successes and retries only remaining failures", async () => {
  const { first, second } = seedRetestBatch();
  const { result } = renderHook(useRequirementReview);
  const advice = { steps: ["在开放前提交预约"], expected: "拒绝预约" };
  let resolveFirst!: (value: typeof advice) => void;
  mockedRetestAdvice.mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve; }));
  mockedRetestAdvice.mockRejectedValueOnce(new Error("invalid model response"));

  act(() => {
    result.current.toggleRetestSelection(first.id, "R1");
    result.current.toggleRetestSelection(second.id, "R1");
  });
  act(() => {
    result.current.generateSelectedRetestAdvice();
    result.current.generateSelectedRetestAdvice();
  });
  expect(result.current.step).toBe("generating-retest-advice-batch");
  expect(mockedRetestAdvice).toHaveBeenCalledTimes(1);
  expect(mockedRetestAdvice).toHaveBeenCalledWith(expect.objectContaining({ note: "失败 1" }),
    expect.objectContaining({ model: "gpt-6.1-sol", viaRelay: true }), "test-key");

  await act(async () => resolveFirst(advice));
  expect(mockedRetestAdvice).toHaveBeenCalledTimes(2);
  expect(mockedRetestAdvice.mock.calls[1][0].note).toBe("失败 2");
  expect(result.current.retestBatchProgress).toEqual({ total: 2, saved: 1, skipped: 0, failed: 1 });
  expect(result.current.selectedRetestItems).toEqual([{ taskId: second.id, requirementId: "R1" }]);
  expect(result.current.acceptanceItems[0]).toMatchObject({ status: "failed", retestAdvice: { ...advice } });

  mockedRetestAdvice.mockResolvedValueOnce(advice);
  await act(async () => result.current.generateSelectedRetestAdvice());
  expect(mockedRetestAdvice).toHaveBeenCalledTimes(3);
  expect(mockedRetestAdvice.mock.calls[2][0].note).toBe("失败 2");
  expect(result.current.retestBatchProgress).toEqual({ total: 1, saved: 1, skipped: 0, failed: 0 });
  expect(result.current.selectedRetestItems).toEqual([]);
  const stored = JSON.parse(localStorage.getItem(workspaceKey)!);
  expect(stored.activeRunId).toBe(first.id);
  expect(stored.runs.map((run: RequirementReview) => run.acceptanceResults?.[0].retestAdvice?.steps)).toEqual([advice.steps, advice.steps]);
});

test("skips changed failures before requesting or saving their retest advice", async () => {
  const { first, second, workspace } = seedRetestBatch();
  const { result } = renderHook(useRequirementReview);
  const advice = { steps: ["提交预约"], expected: "拒绝预约" };
  let resolveFirst!: (value: typeof advice) => void;
  mockedRetestAdvice.mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve; }));
  act(() => {
    result.current.toggleRetestSelection(first.id, "R1");
    result.current.toggleRetestSelection(second.id, "R1");
  });
  act(() => result.current.generateSelectedRetestAdvice());
  expect(mockedRetestAdvice).toHaveBeenCalledTimes(1);

  const changed = JSON.stringify({ ...workspace, runs: workspace.runs.map((run) => ({
    ...run, acceptanceResults: [{ ...run.acceptanceResults[0], repairNote: "其他标签页更新的修复说明" }],
  })) });
  localStorage.setItem(workspaceKey, changed);
  await act(async () => resolveFirst(advice));
  expect(mockedRetestAdvice).toHaveBeenCalledTimes(1);
  expect(result.current.retestBatchProgress).toEqual({ total: 2, saved: 0, skipped: 2, failed: 0 });
  expect(result.current.selectedRetestItems).toEqual([]);
  expect(localStorage.getItem(workspaceKey)).toBe(changed);
});

test("handoff can be revoked, and an identical retest failure starts a new repair attempt", () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-11-24T00:00:00.000Z";
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [task] }));
  const first = renderHook(useRequirementReview);
  act(() => { expect(first.result.current.setAcceptanceRetestRequested("R1", true)).toBe(false); });
  act(() => first.result.current.saveAcceptance("R1", "failed", "仍提前开放"));
  expect(first.result.current.visibleTasks[0].acceptanceStage).toBe("repair");
  act(() => { expect(first.result.current.setAcceptanceRetestRequested("R1", true)).toBe(true); });
  expect(first.result.current.visibleTasks[0].acceptanceStage).toBe("retest");
  expect(first.result.current.canCompleteAcceptance).toBe(false);
  act(() => { expect(first.result.current.setAcceptanceRetestRequested("R1", true)).toBe(false); });
  act(() => { expect(first.result.current.setAcceptanceRetestRequested("R1", false)).toBe(true); });
  expect(first.result.current.acceptanceItems[0].retestRequestedAt).toBeUndefined();
  expect(first.result.current.visibleTasks[0].acceptanceStage).toBe("repair");

  act(() => { expect(first.result.current.saveAcceptanceRepair("R1", "修正服务器校验")).toBe(true); });
  act(() => { expect(first.result.current.setAcceptanceRetestRequested("R1", true)).toBe(true); });
  const handoff = first.result.current.acceptanceItems[0].retestRequestedAt;
  expect(handoff).toEqual(expect.any(String));
  first.unmount();

  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.acceptanceItems[0].retestRequestedAt).toBe(handoff);
  act(() => restored.result.current.setTaskArchived(true));
  act(() => { expect(restored.result.current.setAcceptanceRetestRequested("R1", false)).toBe(false); });
  act(() => restored.result.current.setTaskArchived(false));
  act(() => { expect(restored.result.current.saveAcceptance("R1", "failed", "仍提前开放")).toBe(true); });
  expect(restored.result.current.visibleTasks[0].acceptanceStage).toBe("repair");
  expect(restored.result.current.acceptanceItems[0]).toMatchObject({
    status: "failed",
    note: "仍提前开放",
    history: [{ status: "failed", note: "仍提前开放", repairNote: "修正服务器校验", retestRequestedAt: handoff }],
  });
  expect(restored.result.current.acceptanceItems[0].retestRequestedAt).toBeUndefined();
  act(() => { expect(restored.result.current.saveAcceptance("R1", "failed", "仍提前开放")).toBe(false); });
});

test("keeps the latest valid retest advice with the failed attempt and its history", async () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-11-24T00:00:00.000Z";
  task.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "开放前可预约", repairNote: "增加时段校验" }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [task] }));
  const first = renderHook(useRequirementReview);
  act(() => first.result.current.generateAcceptanceRetestAdvice("R1"));
  expect(mockedRetestAdvice).not.toHaveBeenCalled();

  act(() => first.result.current.setAcceptanceRetestRequested("R1", true));
  const advice = { steps: ["在 07:59 尝试预约"], expected: "拒绝预约" };
  mockedRetestAdvice.mockResolvedValueOnce(advice);
  await act(async () => {
    first.result.current.generateAcceptanceRetestAdvice("R1");
    first.result.current.generateAcceptanceRetestAdvice("R1");
  });
  expect(mockedRetestAdvice).toHaveBeenCalledTimes(1);
  expect(first.result.current.acceptanceCounts.failed).toBe(1);
  first.unmount();

  const restored = renderHook(useRequirementReview);
  const saved = restored.result.current.acceptanceItems[0].retestAdvice;
  expect(saved).toMatchObject({ ...advice, model: { model: "gpt-6.1-sol", viaRelay: true } });
  mockedRetestAdvice.mockRejectedValueOnce(new Error("建议结构有误"));
  await act(async () => restored.result.current.generateAcceptanceRetestAdvice("R1"));
  expect(restored.result.current.error).toBe("建议结构有误");
  expect(restored.result.current.acceptanceItems[0].retestAdvice).toEqual(saved);

  act(() => restored.result.current.saveAcceptance("R1", "passed", "复测拒绝预约"));
  expect(restored.result.current.acceptanceItems[0].retestAdvice).toBeUndefined();
  expect(restored.result.current.acceptanceItems[0].history?.[0]).toMatchObject({ status: "failed", retestAdvice: saved });
});

test("persists checked steps while the result is failed and keeps them with the retest history", () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-12-01T08:00:00.000Z";
  task.acceptanceResults = [{
    requirementId: "R1", status: "failed", note: "允许提前预约",
    retestRequestedAt: "2026-12-01T09:00:00.000Z",
    retestAdvice: { model: DEFAULT_REVIEW_MODELS.reviewer, steps: ["登录", "提交预约"], expected: "拒绝预约" },
  }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [task] }));
  const first = renderHook(useRequirementReview);
  act(() => { expect(first.result.current.setAcceptanceRetestStepCompleted("R1", 1, true)).toBe(true); });
  expect(first.result.current.acceptanceItems[0]).toMatchObject({ status: "failed", retestCompletedSteps: [1] });
  first.unmount();

  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.acceptanceItems[0].retestCompletedSteps).toEqual([1]);
  act(() => { expect(restored.result.current.saveAcceptance("R1", "passed", "复测拒绝预约")).toBe(true); });
  expect(restored.result.current.acceptanceItems[0]).toMatchObject({
    status: "passed", history: [{ status: "failed", retestCompletedSteps: [1] }],
  });
  expect(restored.result.current.acceptanceItems[0].retestCompletedSteps).toBeUndefined();
});

test("merges progress for the same suggestion and rejects a cached checkbox after advice is replaced", () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-12-01T08:00:00.000Z";
  const failure = {
    requirementId: "R1", status: "failed" as const, note: "允许提前预约",
    retestRequestedAt: "2026-12-01T09:00:00.000Z",
    retestAdvice: { model: DEFAULT_REVIEW_MODELS.reviewer, steps: ["登录", "提交预约"], expected: "拒绝预约" },
  };
  const workspace = { activeRunId: task.id, runs: [{ ...task, acceptanceResults: [failure] }] };
  localStorage.setItem(workspaceKey, JSON.stringify(workspace));
  const { result } = renderHook(useRequirementReview);

  localStorage.setItem(workspaceKey, JSON.stringify({
    ...workspace, runs: [{ ...task, acceptanceResults: [{ ...failure, retestCompletedSteps: [0] }] }],
  }));
  act(() => { expect(result.current.setAcceptanceRetestStepCompleted("R1", 1, true)).toBe(true); });
  expect(result.current.acceptanceItems[0].retestCompletedSteps).toEqual([0, 1]);

  const replacement = { ...failure, retestAdvice: { ...failure.retestAdvice, steps: ["切换到测试账号", "提交预约"] } };
  const updated = JSON.stringify({ ...workspace, runs: [{ ...task, acceptanceResults: [replacement] }] });
  localStorage.setItem(workspaceKey, updated);
  act(() => { expect(result.current.setAcceptanceRetestStepCompleted("R1", 0, false)).toBe(false); });
  expect(result.current.error).toMatch(/复测步骤状态已变更/);
  expect(localStorage.getItem(workspaceKey)).toBe(updated);
});

test("invalidates active retest advice when its repair changes or its handoff is withdrawn", async () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-11-24T00:00:00.000Z";
  const advice = { steps: ["复查预约时间"], expected: "按时段拒绝请求" };
  task.acceptanceResults = [{
    requirementId: "R1", status: "failed", note: "超出时段仍可预约", repairNote: "修正弹窗",
    retestRequestedAt: "2026-11-25T00:00:00.000Z", retestAdvice: { ...advice, model: DEFAULT_REVIEW_MODELS.reviewer },
  }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [task] }));
  const { result } = renderHook(useRequirementReview);
  act(() => result.current.saveAcceptanceRepair("R1", "修正服务端校验"));
  expect(result.current.acceptanceItems[0].retestAdvice).toBeUndefined();
  expect(result.current.acceptanceItems[0].retestRequestedAt).toBe("2026-11-25T00:00:00.000Z");
  mockedRetestAdvice.mockResolvedValueOnce(advice);
  await act(async () => result.current.generateAcceptanceRetestAdvice("R1"));
  expect(result.current.acceptanceItems[0].retestAdvice).toMatchObject(advice);
  act(() => result.current.setAcceptanceRetestRequested("R1", false));
  expect(result.current.acceptanceItems[0].retestAdvice).toBeUndefined();
});

test("discards generated advice when another tab changes the repair during generation", async () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-11-24T00:00:00.000Z";
  const failure = {
    requirementId: "R1", status: "failed" as const, note: "过早开放", repairNote: "临时停用预约",
    retestRequestedAt: "2026-11-25T00:00:00.000Z",
  };
  task.acceptanceResults = [failure];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [task] }));
  const { result } = renderHook(useRequirementReview);
  let resolveAdvice!: (advice: { steps: string[]; expected: string }) => void;
  mockedRetestAdvice.mockReturnValueOnce(new Promise((resolve) => { resolveAdvice = resolve; }));
  act(() => result.current.generateAcceptanceRetestAdvice("R1"));

  const changed = { ...task, acceptanceResults: [{ ...failure, repairNote: "按约定时段开放" }] };
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [changed] }));
  await act(async () => resolveAdvice({ steps: ["尝试预约"], expected: "暂停预约" }));
  expect(result.current.error).toMatch(/验收记录已变更/);
  expect(JSON.parse(localStorage.getItem(workspaceKey)!).runs[0]).toEqual(changed);
});

test("does not attach a stale repair note to a newer failure saved in another tab", () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-11-24T00:00:00.000Z";
  task.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "失败一" }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [task] }));
  const { result } = renderHook(useRequirementReview);

  const latest = { ...task, acceptanceResults: [{ requirementId: "R1", status: "failed", note: "失败二" }] };
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [latest] }));
  act(() => { expect(result.current.saveAcceptanceRepair("R1", "针对失败一")).toBe(false); });
  expect(JSON.parse(localStorage.getItem(workspaceKey)!).runs[0]).toEqual(latest);
});

test("completes only after all results pass, preserves evidence and lets a restored task reopen", () => {
  const task = seed();
  const draft = appliedDraft();
  task.versions[0].draft = {
    ...draft,
    requirements: [...draft.requirements, { id: "R2", title: "取消预约", rule: "允许取消", acceptance: "取消后释放座位" }],
  };
  localStorage.setItem(storageKey, JSON.stringify(task));
  const first = renderHook(useRequirementReview);
  act(() => { expect(first.result.current.setAcceptanceCompleted(true)).toBe(false); });

  act(() => first.result.current.approve());
  act(() => first.result.current.saveAcceptance("R1", "passed", "开放时间符合要求"));
  expect(first.result.current.canCompleteAcceptance).toBe(false);
  act(() => first.result.current.saveAcceptance("R2", "failed", "座位未释放"));
  act(() => { expect(first.result.current.setAcceptanceCompleted(true)).toBe(false); });
  act(() => first.result.current.saveAcceptance("R2", "passed", "复测释放成功"));
  const evidence = first.result.current.run?.acceptanceResults;
  expect(first.result.current.canCompleteAcceptance).toBe(true);
  act(() => { expect(first.result.current.setAcceptanceCompleted(true)).toBe(true); });
  const completedAt = first.result.current.run?.acceptanceCompletedAt;
  expect(completedAt).toEqual(expect.any(String));
  act(() => { expect(first.result.current.setAcceptanceCompleted(true)).toBe(false); });
  first.unmount();

  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.run?.acceptanceCompletedAt).toBe(completedAt);
  expect(restored.result.current.visibleTasks[0].status).toBe("验收完成");
  expect(restored.result.current.run?.acceptanceResults).toEqual(evidence);
  act(() => {
    expect(restored.result.current.saveAcceptance("R2", "failed", "回归失败")).toBe(false);
    restored.result.current.generateAcceptancePlan();
  });
  expect(mockedGenerateCases).not.toHaveBeenCalled();

  act(() => restored.result.current.setTaskArchived(true));
  act(() => { expect(restored.result.current.setAcceptanceCompleted(false)).toBe(false); });
  act(() => restored.result.current.setTaskArchived(false));
  act(() => { expect(restored.result.current.setAcceptanceCompleted(false)).toBe(true); });
  expect(restored.result.current.run?.acceptanceCompletedAt).toBeUndefined();
  expect(restored.result.current.run?.acceptanceResults).toEqual(evidence);
  act(() => { expect(restored.result.current.saveAcceptance("R2", "failed", "回归失败")).toBe(true); });
  expect(restored.result.current.canCompleteAcceptance).toBe(false);
});

test("generates a summary only for completed acceptance, keeps it on failure, and clears it on reopening", async () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-12-01T02:00:00.000Z";
  task.acceptanceResults = [{
    requirementId: "R1", status: "passed", note: "复测拒绝提前预约", evidenceUrl: "https://reports.example/pass",
    history: [{ status: "failed", note: "曾允许提前预约", repairNote: "补充时段检查", evidenceUrl: "https://reports.example/fail" }],
  }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [task] }));
  const first = renderHook(useRequirementReview);
  expect(first.result.current.canGenerateAcceptanceSummary).toBe(false);
  act(() => first.result.current.generateAcceptanceSummary());
  expect(mockedAcceptanceSummary).not.toHaveBeenCalled();
  act(() => { expect(first.result.current.setAcceptanceCompleted(true)).toBe(true); });
  expect(first.result.current.canGenerateAcceptanceSummary).toBe(true);

  const text = "预约开放时间的验收已通过，修复后复测确认提前预约会被拒绝。";
  mockedAcceptanceSummary.mockResolvedValueOnce(text);
  await act(async () => {
    first.result.current.generateAcceptanceSummary();
    first.result.current.generateAcceptanceSummary();
  });
  expect(mockedAcceptanceSummary).toHaveBeenCalledTimes(1);
  expect(mockedAcceptanceSummary).toHaveBeenCalledWith({
    title: task.title, items: [{
      requirementId: "R1", title: "开放时间", criterion: "开放时间外拒绝预约", note: "复测拒绝提前预约",
      failures: [{ note: "曾允许提前预约", repairNote: "补充时段检查" }],
    }],
  }, expect.objectContaining({ model: "gpt-6.1-sol", viaRelay: true }), "test-key");
  first.unmount();

  const restored = renderHook(useRequirementReview);
  const saved = restored.result.current.run?.acceptanceSummary;
  expect(saved).toMatchObject({ text, model: { model: "gpt-6.1-sol", viaRelay: true } });
  mockedAcceptanceSummary.mockRejectedValueOnce(new Error("摘要格式无效"));
  await act(async () => restored.result.current.generateAcceptanceSummary());
  expect(restored.result.current.error).toBe("摘要格式无效");
  expect(restored.result.current.run?.acceptanceSummary).toEqual(saved);
  act(() => restored.result.current.setTaskArchived(true));
  expect(restored.result.current.canGenerateAcceptanceSummary).toBe(false);
  act(() => restored.result.current.generateAcceptanceSummary());
  expect(mockedAcceptanceSummary).toHaveBeenCalledTimes(2);
  expect(restored.result.current.run?.acceptanceSummary).toEqual(saved);

  act(() => restored.result.current.setTaskArchived(false));
  act(() => { expect(restored.result.current.setAcceptanceCompleted(false)).toBe(true); });
  expect(restored.result.current.run?.acceptanceSummary).toBeUndefined();
  expect(restored.result.current.run?.acceptanceResults).toEqual(task.acceptanceResults);
});

test.each(["reopened", "notes changed", "archived"] as const)("discards a slow summary after another tab reports %s", async (change) => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  task.approvedAt = "2026-12-01T02:00:00.000Z";
  task.acceptanceCompletedAt = "2026-12-01T02:30:00.000Z";
  const resultRow = { requirementId: "R1", status: "passed" as const, note: "初次通过" };
  task.acceptanceResults = [resultRow];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [task] }));
  const { result } = renderHook(useRequirementReview);
  let resolveSummary!: (text: string) => void;
  mockedAcceptanceSummary.mockReturnValueOnce(new Promise((resolve) => { resolveSummary = resolve; }));
  act(() => result.current.generateAcceptanceSummary());
  expect(result.current.step).toBe("generating-acceptance-summary");

  const latest = { ...task };
  if (change === "reopened") delete latest.acceptanceCompletedAt;
  else if (change === "archived") latest.archived = true;
  else latest.acceptanceResults = [{ ...resultRow, note: "复测后通过" }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [latest] }));
  await act(async () => resolveSummary("任务已通过验收"));

  expect(result.current.error).toMatch(/验收状态或记录已变更/);
  expect(JSON.parse(localStorage.getItem(workspaceKey)!).runs[0]).toEqual(latest);
});

function seedAcceptanceCompletionBatch() {
  const first = seed();
  first.versions[0].draft = appliedDraft();
  first.approvedAt = "2026-12-01T07:30:00.000Z";
  first.title = "交付验收甲";
  first.acceptanceResults = [{
    requirementId: "R1", status: "passed", note: "预约结果符合要求", evidenceUrl: "https://reports.example/acceptance",
    history: [{ status: "failed", note: "超出时段仍可预约" }],
  }];
  const second = { ...first, id: "task-two", title: "交付验收乙" };
  const third = { ...first, id: "task-three", title: "另一批任务" };
  const workspace = { activeRunId: first.id, runs: [first, second, third] };
  localStorage.setItem(workspaceKey, JSON.stringify(workspace));
  return workspace;
}

test("confirms only visible selected ready tasks in one workspace write", () => {
  const workspace = seedAcceptanceCompletionBatch();
  const { result } = renderHook(useRequirementReview);
  expect(result.current.canBatchCompleteAcceptance).toBe(false);
  act(() => result.current.setTaskAcceptanceFilter("ready"));
  act(() => {
    for (const { id } of workspace.runs) result.current.toggleAcceptanceCompletion(id);
  });
  expect(result.current.selectedAcceptanceCompletionIds).toHaveLength(3);
  act(() => result.current.setTaskSearch("交付验收"));
  expect(result.current.selectedAcceptanceCompletionIds).toEqual([workspace.runs[0].id, workspace.runs[1].id]);

  const write = jest.spyOn(Storage.prototype, "setItem");
  try {
    act(() => { expect(result.current.completeSelectedAcceptances()).toBe(true); });
    const writes = write.mock.calls.filter(([key]) => key === workspaceKey);
    expect(writes).toHaveLength(1);
    const saved = JSON.parse(writes[0][1]);
    expect(saved.activeRunId).toBe(workspace.activeRunId);
    expect(saved.runs).toEqual([
      { ...workspace.runs[0], acceptanceCompletedAt: expect.any(String) },
      { ...workspace.runs[1], acceptanceCompletedAt: expect.any(String) },
      workspace.runs[2],
    ]);
    expect(result.current.selectedAcceptanceCompletionIds).toEqual([]);
  } finally {
    write.mockRestore();
  }
});

test("aborts the complete batch when another tab changes one selected passing record", () => {
  const workspace = seedAcceptanceCompletionBatch();
  const { result } = renderHook(useRequirementReview);
  const [first, second, third] = workspace.runs;
  act(() => result.current.setTaskAcceptanceFilter("ready"));
  act(() => result.current.setTaskSearch("交付验收"));
  expect(result.current.visibleAcceptanceCompletionCount).toBe(2);
  act(() => result.current.setVisibleAcceptanceCompletionSelection(true));
  expect(result.current.selectedAcceptanceCompletionIds).toEqual([first.id, second.id]);
  expect(JSON.parse(localStorage.getItem(workspaceKey)!)).toEqual(workspace);
  const latest = JSON.stringify({ ...workspace, runs: [first, {
    ...second, acceptanceResults: [{ ...second.acceptanceResults![0], note: "另一标签页更新通过备注" }],
  }, third] });
  localStorage.setItem(workspaceKey, latest);

  act(() => { expect(result.current.completeSelectedAcceptances()).toBe(false); });
  expect(result.current.acceptanceCompletionError).toMatch(/所选验收结果已变更/);
  expect(result.current.selectedAcceptanceCompletionIds).toEqual([]);
  expect(localStorage.getItem(workspaceKey)).toBe(latest);
});

function seedAcceptanceSummaryBatch() {
  const ready = seedAcceptanceCompletionBatch();
  const runs = ready.runs.map((run, index) => ({
    ...run,
    acceptanceCompletedAt: "2026-12-01T08:00:00.000Z",
    ...(index === 2 && { acceptanceSummary: { model: DEFAULT_REVIEW_MODELS.reviewer, text: "已有交付摘要" } }),
  }));
  const workspace = { activeRunId: runs[0].id, runs };
  localStorage.setItem(workspaceKey, JSON.stringify(workspace));
  return workspace;
}

test("generates acceptance summaries serially and retries only the task whose request failed", async () => {
  const workspace = seedAcceptanceSummaryBatch();
  const [first, second] = workspace.runs.map(({ id, title }) => ({ taskId: id, title }));
  const { result } = renderHook(useRequirementReview);
  let finishFirst!: (text: string) => void;
  mockedAcceptanceSummary.mockReturnValueOnce(new Promise((resolve) => { finishFirst = resolve; }));
  mockedAcceptanceSummary.mockRejectedValueOnce(new Error("模型响应无效"));
  act(() => result.current.setTaskAcceptanceFilter("summary-missing"));
  act(() => {
    for (const run of workspace.runs) result.current.toggleAcceptanceSummary(run.id);
  });
  expect(result.current.selectedAcceptanceSummaryIds).toHaveLength(2);
  expect(result.current.acceptanceSummaryBatchId).toBe(0);
  act(() => result.current.generateSelectedAcceptanceSummaries());
  expect(result.current.acceptanceSummaryBatchId).toBe(1);
  expect(mockedAcceptanceSummary).toHaveBeenCalledTimes(1);
  expect(result.current.step).toBe("generating-acceptance-summary-batch");
  expect(result.current.getAcceptanceSummaryBatchBrief()).toBeNull();
  expect(result.current.acceptanceSummaryBatchItems).toEqual([
    { ...first, status: "running" }, { ...second, status: "queued" },
  ]);
  await act(async () => finishFirst("甲项的验收结果已确认"));
  expect(mockedAcceptanceSummary).toHaveBeenCalledTimes(2);
  expect(result.current.acceptanceSummaryBatchProgress).toEqual({ total: 2, saved: 1, skipped: 0, failed: 1 });
  expect(result.current.acceptanceSummaryBatchItems).toEqual([
    { ...first, status: "saved" }, { ...second, status: "failed" },
  ]);
  expect(result.current.selectedAcceptanceSummaryIds).toEqual([workspace.runs[1].id]);
  expect(result.current.run?.acceptanceSummary?.text).toBe("甲项的验收结果已确认");
  expect(result.current.visibleTasks.map(({ id }) => id)).toEqual([workspace.runs[1].id]);
  expect(result.current.hasAcceptanceSummaryBatchBrief).toBe(true);
  expect(result.current.getAcceptanceSummaryBatchBrief()?.tasks).toEqual([
    { id: workspace.runs[0].id, title: workspace.runs[0].title },
  ]);

  mockedAcceptanceSummary.mockResolvedValueOnce("乙项的验收结果已确认");
  await act(async () => result.current.generateSelectedAcceptanceSummaries());
  expect(result.current.acceptanceSummaryBatchId).toBe(2);
  expect(mockedAcceptanceSummary.mock.calls.map(([input]) => input.title)).toEqual(["交付验收甲", "交付验收乙", "交付验收乙"]);
  expect(result.current.acceptanceSummaryBatchItems).toEqual([{ ...second, status: "saved" }]);
  expect(result.current.selectedAcceptanceSummaryIds).toEqual([]);
  const stored = JSON.parse(localStorage.getItem(workspaceKey)!);
  expect(stored.activeRunId).toBe(workspace.activeRunId);
  expect(stored.runs[2]).toEqual(workspace.runs[2]);
  expect(stored.runs[1].acceptanceResults).toEqual(workspace.runs[1].acceptanceResults);
  expect(stored.runs[1].acceptanceSummary.text).toBe("乙项的验收结果已确认");
  const retryBrief = result.current.getAcceptanceSummaryBatchBrief();
  expect(retryBrief?.tasks).toEqual([{ id: workspace.runs[1].id, title: workspace.runs[1].title }]);
  expect(retryBrief?.buildMarkdown(new Set([workspace.runs[1].id]))).toContain("乙项的验收结果已确认");

  act(() => { result.current.selectTask(workspace.runs[1].id); });
  act(() => { expect(result.current.setAcceptanceCompleted(false)).toBe(true); });
  expect(result.current.hasAcceptanceSummaryBatchBrief).toBe(false);
  expect(result.current.getAcceptanceSummaryBatchBrief()).toBeNull();
});

test("stops after saving the current acceptance summary and starts only the retained target on resume", async () => {
  const { runs: [first, second] } = seedAcceptanceSummaryBatch();
  const { result } = renderHook(useRequirementReview);
  let finishFirst!: (text: string) => void;
  mockedAcceptanceSummary.mockReturnValueOnce(new Promise((resolve) => { finishFirst = resolve; }));

  act(() => result.current.setTaskAcceptanceFilter("summary-missing"));
  act(() => result.current.setVisibleAcceptanceSummarySelection(true));
  act(() => result.current.generateSelectedAcceptanceSummaries());
  expect(result.current.canStopAcceptanceSummaryBatch).toBe(true);
  expect(result.current.acceptanceSummaryStopRequested).toBe(false);

  act(() => result.current.stopAcceptanceSummaryBatch());
  expect(result.current.canStopAcceptanceSummaryBatch).toBe(true);
  expect(result.current.acceptanceSummaryStopRequested).toBe(true);
  expect(mockedAcceptanceSummary).toHaveBeenCalledTimes(1);
  expect(result.current.acceptanceSummaryBatchProgress).toEqual({ total: 2, saved: 0, skipped: 0, failed: 0 });

  await act(async () => finishFirst("已完成当前任务的摘要"));
  expect(mockedAcceptanceSummary.mock.calls.map(([input]) => input.title)).toEqual([first.title]);
  expect(result.current.acceptanceSummaryBatchProgress).toEqual({ total: 2, saved: 1, skipped: 0, failed: 0, unstarted: 1 });
  expect(result.current.acceptanceSummaryBatchItems.map(({ status }) => status)).toEqual(["saved", "queued"]);
  expect(result.current.canStopAcceptanceSummaryBatch).toBe(false);
  expect(result.current.acceptanceSummaryStopRequested).toBe(false);
  expect(result.current.selectedAcceptanceSummaryIds).toEqual([second.id]);
  const brief = result.current.getAcceptanceSummaryBatchBrief();
  expect(brief?.tasks).toEqual([{ id: first.id, title: first.title }]);
  expect(brief?.buildMarkdown(new Set([first.id]))).toContain("已完成当前任务的摘要");

  let finishSecond!: (text: string) => void;
  mockedAcceptanceSummary.mockReturnValueOnce(new Promise((resolve) => { finishSecond = resolve; }));
  act(() => result.current.generateSelectedAcceptanceSummaries());
  expect(result.current.step).toBe("generating-acceptance-summary-batch");
  expect(result.current.canStopAcceptanceSummaryBatch).toBe(false);
  act(() => result.current.stopAcceptanceSummaryBatch());
  expect(result.current.acceptanceSummaryStopRequested).toBe(false);

  await act(async () => finishSecond("已生成余下任务的摘要"));
  expect(mockedAcceptanceSummary.mock.calls.map(([input]) => input.title)).toEqual([first.title, second.title]);
  expect(result.current.acceptanceSummaryBatchProgress).toEqual({ total: 1, saved: 1, skipped: 0, failed: 0 });
  expect(result.current.selectedAcceptanceSummaryIds).toEqual([]);
  expect(result.current.run?.acceptanceSummary?.text).toBe("已完成当前任务的摘要");
});

test("restores a stopped summary batch in the same browser tab and waits for manual continuation", async () => {
  const { runs: [first, second] } = seedAcceptanceSummaryBatch();
  const initial = renderHook(useRequirementReview);
  let finishFirst!: (text: string) => void;
  const response = new Promise<string>((resolve) => { finishFirst = resolve; });
  mockedAcceptanceSummary.mockReturnValueOnce(response);
  act(() => initial.result.current.setTaskAcceptanceFilter("summary-missing"));
  act(() => initial.result.current.setVisibleAcceptanceSummarySelection(true));
  act(() => initial.result.current.generateSelectedAcceptanceSummaries());
  expect(sessionStorage.getItem("requirement-review.acceptance-summary-batch:v1")).toBeNull();
  act(() => initial.result.current.stopAcceptanceSummaryBatch());
  await act(async () => finishFirst("刷新前保存的摘要"));
  initial.unmount();

  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.acceptanceSummaryBatchItems.map(({ status }) => status)).toEqual(["saved", "queued"]);
  expect(restored.result.current.acceptanceSummaryBatchProgress).toEqual({ total: 2, saved: 1, skipped: 0, failed: 0, unstarted: 1 });
  expect(restored.result.current.getAcceptanceSummaryBatchBrief()?.tasks.map(({ id }) => id)).toEqual([first.id]);
  expect(mockedAcceptanceSummary).toHaveBeenCalledTimes(1);
  act(() => restored.result.current.setTaskAcceptanceFilter("summary-missing"));
  expect(restored.result.current.selectedAcceptanceSummaryIds).toEqual([]);
  expect(restored.result.current.resumableAcceptanceSummaryBatchCount).toBe(1);
  mockedAcceptanceSummary.mockResolvedValueOnce("刷新后保存的摘要");
  await act(async () => restored.result.current.continueUnstartedAcceptanceSummaries());
  expect(restored.result.current.getAcceptanceSummaryBatchBrief()?.tasks.map(({ id }) => id)).toEqual([first.id, second.id]);
  expect(mockedAcceptanceSummary.mock.calls.map(([input]) => input.title)).toEqual([first.title, second.title]);
});

test("opens existing batch tasks without moving the current task filters", () => {
  const workspace = seedAcceptanceSummaryBatch();
  const [first, second, other] = workspace.runs;
  localStorage.setItem(workspaceKey, JSON.stringify({ ...workspace, runs: [first, { ...second, archived: true }, other] }));
  writeAcceptanceSummaryBatchCheckpoint({
    items: [
      { taskId: first.id, title: first.title, status: "queued" },
      { taskId: second.id, title: second.title, status: "skipped" },
      { taskId: "missing", title: "已移除任务", status: "failed" },
    ],
    savedSummaries: [],
  });
  const { result } = renderHook(useRequirementReview);
  act(() => {
    result.current.setTaskSearch(first.title);
    result.current.setTaskAcceptanceFilter("summary-missing");
  });
  expect(result.current.visibleTasks.map(({ id }) => id)).toEqual([first.id]);
  expect(result.current.openableAcceptanceSummaryBatchTaskIds).toEqual(new Set([first.id, second.id]));

  act(() => { expect(result.current.selectTask(second.id, { preserveTaskScope: true })).toBe(true); });
  expect(result.current.run?.id).toBe(second.id);
  expect(result.current.showArchived).toBe(false);
  expect(result.current.taskSearch).toBe(first.title);
  expect(result.current.taskAcceptanceFilter).toBe("summary-missing");
  expect(result.current.visibleTasks.map(({ id }) => id)).toEqual([first.id]);

  act(() => result.current.setShowArchived(true));
  act(() => { expect(result.current.selectTask(first.id, { preserveTaskScope: true })).toBe(true); });
  expect(result.current.showArchived).toBe(true);
  expect(result.current.visibleTasks).toEqual([]);
  act(() => { expect(result.current.selectTask("missing", { preserveTaskScope: true })).toBe(false); });
  expect(result.current.run?.id).toBe(first.id);
  expect(result.current.showArchived).toBe(true);
  expect(mockedAcceptanceSummary).not.toHaveBeenCalled();
});

test("continues filtered unstarted tasks inside the original acceptance summary batch", async () => {
  const workspace = seedAcceptanceSummaryBatch();
  const [first, second, existing] = workspace.runs;
  const third = { ...first, id: "queued-third", title: "交付验收丙" };
  const fourth = { ...first, id: "queued-fourth", title: "交付验收丁" };
  localStorage.setItem(workspaceKey, JSON.stringify({ ...workspace, runs: [first, second, third, fourth, existing] }));
  const { result } = renderHook(useRequirementReview);
  let failSecond!: (failure: Error) => void;
  mockedAcceptanceSummary.mockResolvedValueOnce("甲项摘要已保存")
    .mockReturnValueOnce(new Promise((_resolve, reject) => { failSecond = reject; }));

  act(() => result.current.setTaskAcceptanceFilter("summary-missing"));
  act(() => result.current.setVisibleAcceptanceSummarySelection(true));
  act(() => result.current.generateSelectedAcceptanceSummaries());
  await waitFor(() => expect(mockedAcceptanceSummary).toHaveBeenCalledTimes(2));
  const batchId = result.current.acceptanceSummaryBatchId;
  expect(result.current.resumableAcceptanceSummaryBatchCount).toBe(0);
  act(() => result.current.stopAcceptanceSummaryBatch());
  await act(async () => failSecond(new Error("模型响应无效")));
  expect(result.current.acceptanceSummaryBatchId).toBe(batchId);

  expect(result.current.acceptanceSummaryBatchItems.map(({ status }) => status)).toEqual(["saved", "failed", "queued", "queued"]);
  expect(result.current.acceptanceSummaryBatchProgress).toEqual({ total: 4, saved: 1, skipped: 0, failed: 1, unstarted: 2 });
  expect(result.current.resumableAcceptanceSummaryBatchCount).toBe(2);

  act(() => result.current.setTaskSearch(fourth.title));
  expect(result.current.resumableAcceptanceSummaryBatchCount).toBe(1);
  act(() => result.current.toggleAcceptanceSummary(fourth.id));
  expect(result.current.selectedAcceptanceSummaryIds).toEqual([]);
  let finishFourth!: (text: string) => void;
  mockedAcceptanceSummary.mockReturnValueOnce(new Promise((resolve) => { finishFourth = resolve; }));
  act(() => result.current.continueUnstartedAcceptanceSummaries());
  expect(result.current.canStopAcceptanceSummaryBatch).toBe(false);
  expect(result.current.acceptanceSummaryBatchProgress).toEqual({ total: 4, saved: 1, skipped: 0, failed: 1 });
  expect(result.current.acceptanceSummaryBatchItems.map(({ status }) => status)).toEqual(["saved", "failed", "queued", "running"]);
  await act(async () => finishFourth("丁项摘要已保存"));

  expect(result.current.acceptanceSummaryBatchProgress).toEqual({ total: 4, saved: 2, skipped: 0, failed: 1, unstarted: 1 });
  expect(result.current.resumableAcceptanceSummaryBatchCount).toBe(0);
  expect(result.current.getAcceptanceSummaryBatchBrief()?.tasks.map(({ id }) => id)).toEqual([first.id, fourth.id]);
  act(() => result.current.continueUnstartedAcceptanceSummaries());
  expect(mockedAcceptanceSummary).toHaveBeenCalledTimes(3);

  act(() => result.current.setTaskSearch(""));
  expect(result.current.retryableAcceptanceSummaryBatchCount).toBe(1);
  expect(result.current.resumableAcceptanceSummaryBatchCount).toBe(1);
  mockedAcceptanceSummary.mockResolvedValueOnce("丙项摘要已保存");
  await act(async () => result.current.continueUnstartedAcceptanceSummaries());
  expect(result.current.acceptanceSummaryBatchId).toBe(batchId);
  expect(mockedAcceptanceSummary.mock.calls.map(([input]) => input.title)).toEqual([first.title, second.title, fourth.title, third.title]);
  expect(result.current.acceptanceSummaryBatchItems.map(({ status }) => status)).toEqual(["saved", "failed", "saved", "saved"]);
  expect(result.current.acceptanceSummaryBatchProgress).toEqual({ total: 4, saved: 3, skipped: 0, failed: 1 });
  expect(result.current.getAcceptanceSummaryBatchBrief()?.tasks.map(({ id }) => id)).toEqual([first.id, third.id, fourth.id]);
});

test("retries filtered failures in place and retains the original summary batch", async () => {
  const workspace = seedAcceptanceSummaryBatch();
  const [first, second, existing] = workspace.runs;
  const third = { ...first, id: "retry-third", title: "交付验收丙" };
  const fourth = { ...first, id: "retry-fourth", title: "交付验收丁" };
  localStorage.setItem(workspaceKey, JSON.stringify({ ...workspace, runs: [first, second, third, fourth, existing] }));
  const { result } = renderHook(useRequirementReview);
  let failThird!: (failure: Error) => void;
  mockedAcceptanceSummary.mockResolvedValueOnce("甲项摘要已保存")
    .mockRejectedValueOnce(new Error("乙项响应无效"))
    .mockReturnValueOnce(new Promise((_resolve, reject) => { failThird = reject; }));

  act(() => result.current.setTaskAcceptanceFilter("summary-missing"));
  act(() => result.current.setVisibleAcceptanceSummarySelection(true));
  act(() => result.current.generateSelectedAcceptanceSummaries());
  await waitFor(() => expect(mockedAcceptanceSummary).toHaveBeenCalledTimes(3));
  const batchId = result.current.acceptanceSummaryBatchId;
  act(() => result.current.stopAcceptanceSummaryBatch());
  await act(async () => failThird(new Error("丙项响应无效")));
  expect(result.current.acceptanceSummaryBatchItems.map(({ status }) => status)).toEqual(["saved", "failed", "failed", "queued"]);

  act(() => result.current.setTaskSearch(second.title));
  expect(result.current.retryableAcceptanceSummaryBatchCount).toBe(1);
  act(() => result.current.toggleAcceptanceSummary(second.id));
  expect(result.current.selectedAcceptanceSummaryIds).toEqual([]);
  mockedAcceptanceSummary.mockRejectedValueOnce(new Error("仍需重试"));
  await act(async () => result.current.retryFailedAcceptanceSummaries());
  expect(result.current.acceptanceSummaryBatchId).toBe(batchId);
  expect(result.current.acceptanceSummaryBatchProgress).toEqual({ total: 4, saved: 1, skipped: 0, failed: 2, unstarted: 1 });
  expect(result.current.getAcceptanceSummaryBatchBrief()?.tasks.map(({ id }) => id)).toEqual([first.id]);

  mockedAcceptanceSummary.mockResolvedValueOnce("乙项摘要已保存");
  await act(async () => result.current.retryFailedAcceptanceSummaries());
  expect(result.current.acceptanceSummaryBatchId).toBe(batchId);
  expect(mockedAcceptanceSummary.mock.calls.map(([input]) => input.title)).toEqual([first.title, second.title, third.title, second.title, second.title]);
  expect(result.current.acceptanceSummaryBatchItems.map(({ taskId, status }) => [taskId, status])).toEqual([
    [first.id, "saved"], [second.id, "saved"], [third.id, "failed"], [fourth.id, "queued"],
  ]);
  expect(result.current.acceptanceSummaryBatchProgress).toEqual({ total: 4, saved: 2, skipped: 0, failed: 1, unstarted: 1 });
  const brief = result.current.getAcceptanceSummaryBatchBrief();
  expect(brief?.tasks.map(({ id }) => id)).toEqual([first.id, second.id]);
  expect(brief?.buildMarkdown(new Set([first.id, second.id]))).toContain("乙项摘要已保存");
  act(() => result.current.setTaskSearch(""));
  expect(result.current.retryableAcceptanceSummaryBatchCount).toBe(1);
  expect(result.current.resumableAcceptanceSummaryBatchCount).toBe(1);
});

test("skips a changed summary target before the request and after a pending response", async () => {
  const workspace = seedAcceptanceSummaryBatch();
  const { result } = renderHook(useRequirementReview);
  let finishFirst!: (text: string) => void;
  mockedAcceptanceSummary.mockReturnValueOnce(new Promise((resolve) => { finishFirst = resolve; }));
  const [first, second, existing] = workspace.runs;
  act(() => result.current.setTaskAcceptanceFilter("summary-missing"));
  expect(result.current.visibleAcceptanceSummaryCount).toBe(2);
  act(() => result.current.setVisibleAcceptanceSummarySelection(true));
  expect(result.current.selectedAcceptanceSummaryIds).toEqual([first.id, second.id]);
  expect(mockedAcceptanceSummary).not.toHaveBeenCalled();
  act(() => result.current.generateSelectedAcceptanceSummaries());
  act(() => result.current.setVisibleAcceptanceSummarySelection(false));
  expect(result.current.selectedAcceptanceSummaryIds).toEqual([first.id, second.id]);
  const latest = JSON.stringify({ ...workspace, runs: [{
    ...first, title: "改名后的任务", acceptanceResults: [{ ...first.acceptanceResults![0], note: "验收过程补充说明" }],
  }, { ...second, acceptanceSummary: { model: DEFAULT_REVIEW_MODELS.reviewer, text: "其他标签页保存的摘要" } }, existing] });
  localStorage.setItem(workspaceKey, latest);
  await act(async () => finishFirst("基于上一次记录生成的内容"));
  expect(mockedAcceptanceSummary).toHaveBeenCalledTimes(1);
  expect(result.current.acceptanceSummaryBatchProgress).toEqual({ total: 2, saved: 0, skipped: 2, failed: 0 });
  expect(result.current.acceptanceSummaryBatchItems).toEqual([
    { taskId: first.id, title: first.title, status: "skipped" },
    { taskId: second.id, title: second.title, status: "skipped" },
  ]);
  expect(result.current.selectedAcceptanceSummaryIds).toEqual([]);
  expect(result.current.hasAcceptanceSummaryBatchBrief).toBe(false);
  expect(localStorage.getItem(workspaceKey)).toBe(latest);
});

test("checks current saved evidence when another tab updates a passing result before confirmation", () => {
  const task = seed();
  task.approvedAt = "2026-11-24T00:00:00.000Z";
  task.versions[0].draft = appliedDraft();
  task.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "" }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [task] }));
  const { result } = renderHook(useRequirementReview);
  expect(result.current.canCompleteAcceptance).toBe(true);

  const changed = { ...task, acceptanceResults: [{ requirementId: "R1", status: "failed", note: "另一标签页记录回归失败" }] };
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: task.id, runs: [changed] }));
  act(() => { expect(result.current.setAcceptanceCompleted(true)).toBe(false); });
  expect(JSON.parse(localStorage.getItem(workspaceKey)!).runs[0]).toEqual(changed);
});

test("generates cases once for a confirmed task and preserves its saved evidence", async () => {
  const task = seed();
  task.versions[0].draft = appliedDraft();
  localStorage.setItem(storageKey, JSON.stringify(task));
  const cases = [{ requirementId: "R1", scenario: "开放前预约", steps: ["07:59 提交预约"], expected: "拒绝预约" }];
  mockedGenerateCases.mockResolvedValueOnce(cases);
  const first = renderHook(useRequirementReview);
  act(() => first.result.current.generateAcceptancePlan());
  expect(mockedGenerateCases).not.toHaveBeenCalled();

  act(() => first.result.current.approve());
  act(() => { expect(first.result.current.saveAcceptance("R1", "failed", "实际可预约")).toBe(true); });
  await act(async () => {
    first.result.current.generateAcceptancePlan();
    first.result.current.generateAcceptancePlan();
  });
  expect(mockedGenerateCases).toHaveBeenCalledTimes(1);
  expect(mockedGenerateCases).toHaveBeenCalledWith(
    task.versions[0].draft, expect.objectContaining({ model: "gpt-6.1-sol", viaRelay: true }), "test-key",
  );
  first.unmount();

  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.run?.acceptancePlan?.cases).toEqual(cases);
  expect(restored.result.current.acceptanceItems[0]).toMatchObject({ status: "failed", note: "实际可预约" });

  mockedGenerateCases.mockRejectedValueOnce(new Error("模型未覆盖全部需求"));
  await act(async () => restored.result.current.generateAcceptancePlan());
  expect(restored.result.current.error).toBe("模型未覆盖全部需求");
  expect(restored.result.current.run?.acceptancePlan?.cases).toEqual(cases);

  act(() => restored.result.current.setTaskArchived(true));
  act(() => restored.result.current.generateAcceptancePlan());
  expect(mockedGenerateCases).toHaveBeenCalledTimes(2);
});

test("import keeps duplicate local tasks and restores new task history after reload", async () => {
  const local = seed();
  const imported = {
    ...local,
    id: "restored",
    title: "已确认的阅读任务",
    versions: [local.versions[0], { ...local.versions[0], draft: appliedDraft() }],
    approvedAt: "2026-11-22T00:00:00.000Z",
  };
  const backup = serializeReviewBackup({
    activeRunId: imported.id,
    runs: [{ ...local, title: "旧的副本" }, imported],
  });
  const { result, unmount } = renderHook(useRequirementReview);

  await act(() => result.current.importBackup(backupFile(backup)));
  expect(result.current.backupNotice).toBe("已导入 1 项任务，跳过 1 项已有任务。");
  expect(result.current.run).toEqual(local);
  await act(() => result.current.importBackup(backupFile(backup)));
  expect(result.current.backupNotice).toBe("已导入 0 项任务，跳过 2 项已有任务。");
  unmount();

  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.tasks).toHaveLength(2);
  act(() => { restored.result.current.selectTask(imported.id); });
  expect(restored.result.current.run).toEqual(imported);
});

test("a rejected backup or storage write leaves the current workspace intact", async () => {
  const local = seed();
  const imported = { ...local, id: "restored" };
  const { result } = renderHook(useRequirementReview);
  await act(() => result.current.importBackup(backupFile("{")));
  expect(result.current.backupError).toMatch(/JSON/);
  expect(result.current.run).toEqual(local);

  const write = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("quota", "QuotaExceededError");
  });
  try {
    const backup = serializeReviewBackup({ activeRunId: imported.id, runs: [imported] });
    await act(() => result.current.importBackup(backupFile(backup)));
    expect(result.current.backupError).toMatch(/无法保存任务/);
    expect(result.current.backupNotice).toBeUndefined();
    expect(result.current.tasks.map(({ id }) => id)).toEqual([local.id]);
    expect(localStorage.getItem(workspaceKey)).toBeNull();
  } finally {
    write.mockRestore();
  }
});

test("saving a decision persists it but still requires application and a fresh review", () => {
  seed();
  const { result, unmount } = renderHook(useRequirementReview);
  act(() => result.current.saveQuestionAnswer("Q1", " 08:00–20:00 "));
  expect(result.current.latest?.draft.questions[0]).toMatchObject({ answer: "08:00–20:00", status: "answered" });
  expect(result.current.unansweredBlockingCount).toBe(0);
  expect(result.current.unappliedAnswerCount).toBe(1);
  expect(result.current.canApprove).toBe(false);
  unmount();
  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.latest?.draft.questions[0].answer).toBe("08:00–20:00");
  expect(restored.result.current.canApprove).toBe(false);
});

test("answer application creates a new draft, reviews it and permits confirmation", async () => {
  seed();
  mockedRevise.mockResolvedValue(appliedDraft());
  const { result } = renderHook(useRequirementReview);
  act(() => result.current.saveQuestionAnswer("Q1", "08:00–20:00"));
  act(() => result.current.applyClarifications());
  await waitFor(() => expect(result.current.step).toBeNull());
  expect(mockedRevise).toHaveBeenCalledWith("明确开放时间", expect.objectContaining({
    questions: [expect.objectContaining({ answer: "08:00–20:00", status: "answered" })],
  }), [], expect.anything(), "test-key", "answers");
  expect(mockedReview).toHaveBeenCalledWith("明确开放时间", appliedDraft(), expect.anything(), "test-key");
  expect(result.current.run?.versions).toHaveLength(2);
  expect(result.current.run?.versions[0].draft.requirements[0].rule).toBe("等待确认");
  expect(result.current.canApprove).toBe(true);
  act(() => result.current.approve());
  expect(result.current.run?.approvedAt).toEqual(expect.any(String));
});

test("application failure preserves the saved answer and the original draft for retry", async () => {
  seed();
  mockedRevise.mockRejectedValue(new Error("模型请求失败"));
  const { result } = renderHook(useRequirementReview);
  act(() => result.current.saveQuestionAnswer("Q1", "08:00–20:00"));
  act(() => result.current.applyClarifications());
  await waitFor(() => expect(result.current.error).toBe("模型请求失败"));
  expect(result.current.run?.versions).toHaveLength(1);
  expect(result.current.latest?.draft.questions[0]).toMatchObject({ answer: "08:00–20:00", status: "answered" });
  expect(result.current.canApprove).toBe(false);
});

test("review failure keeps the applied draft and only retries review", async () => {
  seed();
  mockedRevise.mockResolvedValue(appliedDraft());
  mockedReview.mockRejectedValueOnce(new Error("评审失败")).mockResolvedValueOnce([]);
  const { result } = renderHook(useRequirementReview);
  act(() => result.current.saveQuestionAnswer("Q1", "08:00–20:00"));
  act(() => result.current.applyClarifications());
  await waitFor(() => expect(result.current.error).toBe("评审失败"));
  expect(result.current.run?.versions).toHaveLength(2);
  expect(result.current.latest?.draft.questions[0].status).toBe("applied");
  expect(result.current.canApprove).toBe(false);
  act(() => result.current.retryReview());
  await waitFor(() => expect(result.current.canApprove).toBe(true));
  expect(mockedRevise).toHaveBeenCalledTimes(1);
});

test("changing an applied answer requires applying and reviewing the new decision", () => {
  const run = seed();
  run.versions[0].draft = appliedDraft();
  localStorage.setItem(storageKey, JSON.stringify(run));
  const { result } = renderHook(useRequirementReview);
  expect(result.current.canApprove).toBe(true);
  act(() => result.current.saveQuestionAnswer("Q1", "09:00–19:00"));
  expect(result.current.canApprove).toBe(false);
  expect(result.current.latest?.draft.questions[0].status).toBe("answered");
});

test("approved tasks and blank submissions cannot alter saved facts", () => {
  const run = seed();
  run.versions[0].draft = appliedDraft();
  run.approvedAt = "2026-11-18";
  localStorage.setItem(storageKey, JSON.stringify(run));
  const { result } = renderHook(useRequirementReview);
  act(() => result.current.saveQuestionAnswer("Q1", "替换规则"));
  act(() => result.current.saveQuestionAnswer("Q1", "  "));
  expect(result.current.latest?.draft.questions[0]).toMatchObject({ answer: "08:00–20:00", status: "applied" });
  expect(mockedRevise).not.toHaveBeenCalled();
});

test("creating a new task keeps the old decisions, versions and approval", async () => {
  const original = seed();
  original.versions[0].draft = appliedDraft();
  original.approvedAt = "2026-11-18";
  localStorage.setItem(storageKey, JSON.stringify(original));
  const { result } = renderHook(useRequirementReview);
  expect(result.current.tasks).toEqual([expect.objectContaining({ id: "task", status: "待验收" })]);

  act(() => { expect(result.current.reset()).toBe(true); });
  expect(result.current.run).toBeNull();
  expect(result.current.tasks).toHaveLength(1);
  act(() => result.current.start("新需求", "新需求的独立约束"));
  await waitFor(() => expect(result.current.latest?.review).toBeDefined());
  expect(result.current.tasks).toHaveLength(2);
  expect(result.current.run?.id).toBe("new-task-a");
  expect(result.current.latest?.draft.questions).toEqual([]);
  act(() => { expect(result.current.selectTask("task")).toBe(true); });
  expect(result.current.run).toEqual(original);
  expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual(original);
});

test("refresh restores both tasks and the selected task without mixing their answers", async () => {
  seed();
  const { result, unmount } = renderHook(useRequirementReview);
  act(() => result.current.saveQuestionAnswer("Q1", "08:00–20:00"));
  act(() => result.current.reset());
  act(() => result.current.start("新需求", "另一份原始需求"));
  await waitFor(() => expect(result.current.latest?.review).toBeDefined());
  act(() => result.current.selectTask("task"));
  unmount();

  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.tasks).toHaveLength(2);
  expect(restored.result.current.run?.id).toBe("task");
  expect(restored.result.current.latest?.draft.questions[0]).toMatchObject({ answer: "08:00–20:00", status: "answered" });
  expect(restored.result.current.canApprove).toBe(false);
  act(() => restored.result.current.selectTask("new-task-a"));
  expect(restored.result.current.run?.brief).toBe("另一份原始需求");
  expect(restored.result.current.latest?.draft.questions).toEqual([]);
});

test("refreshing the new-task form keeps history and does not reimport the legacy task", () => {
  seed();
  const { result, unmount } = renderHook(useRequirementReview);
  act(() => result.current.reset());
  expect(JSON.parse(localStorage.getItem(workspaceKey)!).activeRunId).toBeNull();
  unmount();

  const restored = renderHook(useRequirementReview);
  expect(restored.result.current.run).toBeNull();
  expect(restored.result.current.tasks).toHaveLength(1);
  act(() => { expect(restored.result.current.selectTask("missing")).toBe(false); });
  expect(restored.result.current.run).toBeNull();
});

test("resuming an earlier task applies its answers and confirms it without changing another task", async () => {
  seed();
  mockedRevise.mockResolvedValue(appliedDraft());
  const { result } = renderHook(useRequirementReview);
  act(() => result.current.saveQuestionAnswer("Q1", "08:00–20:00"));
  act(() => result.current.reset());
  act(() => result.current.start("独立任务", "不受其他任务的返修影响"));
  await waitFor(() => expect(result.current.latest?.review).toBeDefined());
  const secondTask = result.current.run;
  act(() => result.current.selectTask("task"));
  act(() => result.current.applyClarifications());
  await waitFor(() => expect(result.current.canApprove).toBe(true));
  act(() => result.current.approve());
  expect(result.current.run?.versions).toHaveLength(2);
  expect(result.current.run?.approvedAt).toEqual(expect.any(String));
  expect(result.current.tasks.find(({ id }) => id === "task")?.status).toBe("待验收");
  act(() => result.current.selectTask("new-task-a"));
  expect(result.current.run).toEqual(secondTask);
  expect(result.current.run?.approvedAt).toBeUndefined();
});

test("model work blocks task switching and new-task creation until it finishes", async () => {
  seed();
  let finishAnalysis!: (draft: RequirementDraft) => void;
  mockedAnalyze.mockImplementationOnce(() => new Promise((resolve) => { finishAnalysis = resolve; }));
  const { result } = renderHook(useRequirementReview);
  act(() => result.current.reset());
  act(() => result.current.start("处理中任务", "保持任务隔离"));
  expect(result.current.step).toBe("analyzing");
  act(() => {
    expect(result.current.selectTask("task")).toBe(false);
    expect(result.current.reset()).toBe(false);
  });
  expect(result.current.run?.id).toBe("new-task-a");
  await act(async () => finishAnalysis({ ...appliedDraft(), questions: [] }));
  await waitFor(() => expect(result.current.step).toBeNull());
  act(() => result.current.selectTask("task"));
  expect(result.current.latest?.draft.requirements[0].rule).toBe("等待确认");
  act(() => result.current.selectTask("new-task-a"));
  expect(result.current.latest?.draft.requirements[0].rule).toBe("08:00–20:00");
});

test("an analysis failure remains in history and can be resumed after visiting another task", async () => {
  seed();
  mockedAnalyze.mockRejectedValueOnce(new Error("临时失败"));
  const { result } = renderHook(useRequirementReview);
  act(() => result.current.reset());
  act(() => result.current.start("失败任务", "之后继续分析"));
  await waitFor(() => expect(result.current.error).toBe("临时失败"));
  expect(result.current.tasks[0]).toMatchObject({ title: "失败任务", versionCount: 0, status: "待分析" });
  act(() => result.current.selectTask("task"));
  expect(result.current.error).toBeUndefined();
  act(() => result.current.selectTask("new-task-a"));
  act(() => result.current.start(result.current.run!.title, result.current.run!.brief));
  await waitFor(() => expect(result.current.latest?.review).toBeDefined());
  expect(result.current.tasks).toHaveLength(2);
  expect(result.current.run?.id).toBe("new-task-a");
});

test("a first self-review needs only analyst credentials and sends a later revision for independent review", async () => {
  jest.mocked(getAgentRelayConnection).mockReturnValue(null);
  const { analyst, reviewer } = DEFAULT_REVIEW_MODELS;
  const draft = { ...appliedDraft(), questions: [] };
  const issue: ReviewIssue = { id: "I1", requirementId: "R1", severity: "blocking", problem: "缺少时段", suggestion: "补充时段" };
  let finishSelfReview!: (result: { draft: RequirementDraft; issues: ReviewIssue[] }) => void;
  mockedSelfReview.mockImplementationOnce(() => new Promise((resolve) => { finishSelfReview = resolve; }));
  mockedRevise.mockResolvedValue(draft);
  const { result } = renderHook(useRequirementReview);

  act(() => result.current.setKey(analyst.provider, "analyst-key"));
  act(() => result.current.start("座位预约", "明确开放时间", "self-review"));
  expect(result.current.step).toBe("self-reviewing");
  expect(result.current.run?.versions).toEqual([]);
  await act(async () => finishSelfReview({ draft, issues: [issue] }));

  expect(mockedSelfReview).toHaveBeenCalledTimes(1);
  expect(mockedSelfReview).toHaveBeenCalledWith(expect.objectContaining({ initialReviewMode: "self-review" }), analyst, "analyst-key");
  expect(mockedAnalyze).not.toHaveBeenCalled();
  expect(mockedReview).not.toHaveBeenCalled();
  expect(result.current.latest).toMatchObject({ draft, analyst, review: { reviewer: analyst, issues: [issue] } });
  expect(result.current.canApprove).toBe(false);
  expect(result.current.selectedIds).toEqual([issue.id]);

  act(() => result.current.setKey(reviewer.provider, "reviewer-key"));
  act(() => result.current.submitRevision());
  await waitFor(() => expect(result.current.canApprove).toBe(true));
  expect(mockedReview).toHaveBeenCalledWith("明确开放时间", draft, reviewer, "reviewer-key");
  expect(mockedSelfReview).toHaveBeenCalledTimes(1);
  expect(result.current.run?.versions).toHaveLength(2);
  expect(result.current.run?.versions[0].review?.reviewer).toEqual(analyst);
  expect(result.current.latest?.review?.reviewer).toEqual(reviewer);
});

test("a failed self-review is retried in the same mode and task after reload", async () => {
  mockedSelfReview.mockRejectedValueOnce(new Error("自审返回格式错误"))
    .mockResolvedValueOnce({ draft: { ...appliedDraft(), questions: [] }, issues: [] });
  const first = renderHook(useRequirementReview);
  act(() => first.result.current.start("座位预约", "明确开放时间", "self-review"));
  await waitFor(() => expect(first.result.current.error).toBe("自审返回格式错误"));
  expect(first.result.current.run).toMatchObject({ id: "new-task-a", initialReviewMode: "self-review", versions: [] });
  first.unmount();

  const restored = renderHook(useRequirementReview);
  act(() => restored.result.current.start("座位预约", "明确开放时间"));
  await waitFor(() => expect(restored.result.current.canApprove).toBe(true));
  expect(restored.result.current.run).toMatchObject({ id: "new-task-a", initialReviewMode: "self-review" });
  expect(restored.result.current.tasks).toHaveLength(1);
  expect(mockedSelfReview).toHaveBeenCalledTimes(2);
  expect(mockedReview).not.toHaveBeenCalled();
  expect(mockedAnalyze).not.toHaveBeenCalled();
});
