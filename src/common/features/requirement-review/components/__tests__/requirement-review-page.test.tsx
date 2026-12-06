import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Link } from "react-router-dom";
import { getAgentRelayConnection } from "@/core/stores/agent-relay.store";
import { analyzeAndSelfReviewRequirement, generateAcceptanceCases, generateAcceptanceSummary, generateRetestAdvice, reviewDraft, reviseDraft } from "../../managers/review-model.manager";
import { downloadReviewFile } from "../../services/download-review-file";
import { getReviewAcceptanceSummaryTarget } from "../../services/review-acceptance-summary";
import { captureSavedBatchSummary, writeAcceptanceSummaryBatchCheckpoint } from "../../services/review-acceptance-summary-batch-checkpoint";
import { RequirementReviewPage } from "../requirement-review-page";
import { DEFAULT_REVIEW_MODELS, REVIEW_TASK_ACCEPTANCE_LABELS, type RequirementReview, type ReviewIssue } from "../../types";

jest.mock("react-router-dom", () => ({ Link: jest.fn() }));
jest.mock("@/core/config/local-agent-relay", () => ({ LOCAL_AGENT_RELAY_KEY: "local-server" }));
jest.mock("@/core/stores/agent-relay.store", () => ({
  useAgentRelayStore: () => true,
  getAgentRelayConnection: jest.fn(),
}));
jest.mock("../../managers/review-model.manager", () => ({
  analyzeAndSelfReviewRequirement: jest.fn(), analyzeRequirement: jest.fn(),
  generateAcceptanceCases: jest.fn(), generateAcceptanceSummary: jest.fn(), generateRetestAdvice: jest.fn(),
  reviewDraft: jest.fn(), reviseDraft: jest.fn(),
}));
jest.mock("../../services/download-review-file", () => ({ downloadReviewFile: jest.fn() }));
jest.mock("../review-relay-settings", () => ({ ReviewRelaySettings: () => null }));
jest.mock("../review-model-settings", () => ({ ReviewModelSettings: () => null }));

const workspaceKey = "persisted_state:requirement-review.workspace:v1";

function task(id: string): RequirementReview {
  return {
    id, title: "任务" + id, brief: "确认每日上限", versions: [{
      analyst: DEFAULT_REVIEW_MODELS.analyst,
      addressedIssues: [],
      draft: {
        summary: "阅读打卡",
        requirements: [{ id: "R1", title: "每日上限", rule: "等待确认", acceptance: "等待确认" }],
        questions: [{ id: "Q1", question: "每日上限是多少？", blocking: true, answer: "", status: "pending" }],
      },
      review: { reviewer: DEFAULT_REVIEW_MODELS.reviewer, issues: [] },
    }],
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  jest.mocked(Link).mockImplementation(({ children, to }) => <a href={String(to)}>{children}</a>);
  jest.mocked(downloadReviewFile).mockClear();
});

test("keeps the selected self-review mode on retry and labels the first and revised versions", async () => {
  const relay = { baseUrl: "https://relay.example", protocol: "responses" as const, model: "test-model", apiKey: "test-key" };
  const selfReview = jest.mocked(analyzeAndSelfReviewRequirement);
  const independentReview = jest.mocked(reviewDraft);
  const draft = { ...task("A").versions[0].draft, questions: [] };
  const issue: ReviewIssue = {
    id: "I1", requirementId: "R1", severity: "blocking", problem: "每日上限缺失", suggestion: "补齐上限",
  };
  jest.mocked(getAgentRelayConnection).mockReturnValueOnce(relay);
  selfReview.mockRejectedValueOnce(new Error("模型请求逾时"));
  render(<RequirementReviewPage />);

  const mode = screen.getByRole("combobox", { name: "首轮评审方式" });
  expect(mode).toHaveValue("independent");
  fireEvent.change(mode, { target: { value: "self-review" } });
  fireEvent.change(screen.getByLabelText("需求标题"), { target: { value: "阅读打卡" } });
  fireEvent.change(screen.getByLabelText("原始需求"), { target: { value: "需明确每日上限" } });
  fireEvent.click(screen.getByRole("button", { name: "开始评审" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("模型请求逾时");
  expect(screen.getByText("首轮单次自审")).toBeVisible();

  let resolveRetry!: (value: { draft: typeof draft; issues: ReviewIssue[] }) => void;
  selfReview.mockReturnValueOnce(new Promise((resolve) => { resolveRetry = resolve; }));
  jest.mocked(getAgentRelayConnection).mockReturnValueOnce(relay);
  fireEvent.click(screen.getByRole("button", { name: "重试单次自审" }));
  expect(screen.getByText("分析 Agent 正在起草并自审")).toBeVisible();
  await act(async () => { resolveRetry({ draft, issues: [issue] }); });
  expect(screen.getByRole("heading", { name: "自审意见" })).toBeVisible();
  expect(screen.getByRole("button", { name: "确认交付" })).toBeDisabled();
  expect(selfReview).toHaveBeenCalledTimes(2);
  expect(independentReview).not.toHaveBeenCalled();

  jest.mocked(getAgentRelayConnection).mockReturnValueOnce(relay).mockReturnValueOnce(relay).mockReturnValueOnce(relay);
  jest.mocked(reviseDraft).mockResolvedValueOnce({ ...draft, summary: "明确每日上限" });
  independentReview.mockResolvedValueOnce([]);
  expect(screen.getByRole("checkbox", { name: "选择意见 I1 · R1" })).toBeChecked();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /退回修改/ })); });
  expect(screen.getByRole("heading", { name: "评审意见" })).toBeVisible();
  expect(screen.getByRole("button", { name: "确认交付" })).toBeEnabled();
  expect(independentReview).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole("combobox", { name: "草稿版本" }), { target: { value: "0" } });
  expect(screen.getByRole("heading", { name: "自审意见" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "新建需求" }));
  expect(screen.getByRole("combobox", { name: "首轮评审方式" })).toHaveValue("independent");
});

test("restores only the current task's saved retest draft and keeps repair input while saving it", () => {
  const runs = [task("A"), task("B")];
  for (const run of runs) {
    run.versions[0].draft.questions = [];
    run.approvedAt = "2026-12-01T08:00:00.000Z";
    run.acceptanceResults = [{
      requirementId: "R1", status: "failed", note: "原失败备注", retestRequestedAt: "2026-12-01T09:00:00.000Z",
    }];
  }
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  render(<RequirementReviewPage />);

  const checklist = () => within(screen.getByRole("region", { name: "验收清单" }));
  fireEvent.change(checklist().getByLabelText("修复说明 R1"), { target: { value: "尚未保存的修复说明" } });
  fireEvent.change(checklist().getByLabelText("验收结果 R1"), { target: { value: "passed" } });
  fireEvent.change(checklist().getByLabelText("验收备注 R1"), { target: { value: "本轮草稿" } });
  fireEvent.change(checklist().getByLabelText("证据链接 R1"), { target: { value: "https://reports.example/retest" } });
  fireEvent.click(checklist().getByRole("button", { name: "保存 R1 复测草稿" }));

  expect(checklist().getByText("已保存复测草稿")).toBeVisible();
  expect(checklist().getByText("未通过", { selector: "span" })).toBeVisible();
  expect(checklist().getByLabelText("修复说明 R1")).toHaveValue("尚未保存的修复说明");

  fireEvent.click(screen.getByRole("button", { name: "打开任务 任务B" }));
  expect(checklist().getByLabelText("验收结果 R1")).toHaveValue("failed");
  expect(checklist().getByLabelText("验收备注 R1")).toHaveValue("原失败备注");
  fireEvent.click(screen.getByRole("button", { name: "打开任务 任务A" }));
  expect(checklist().getByLabelText("验收结果 R1")).toHaveValue("passed");
  expect(checklist().getByLabelText("验收备注 R1")).toHaveValue("本轮草稿");
  expect(checklist().getByLabelText("证据链接 R1")).toHaveValue("https://reports.example/retest");
});

test("reads backend attempt records on demand and discards refreshes after switching tasks", async () => {
  const runs = [{ ...task("A"), initialReviewJobId: "job-alpha" }, { ...task("B"), initialReviewJobId: "job-beta" }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  const startedAt = Date.parse("2026-12-01T08:00:00.000Z");
  const response = (data: unknown, status = 200) => ({
    ok: status === 200, status, json: async () => data,
  }) as Response;
  const report = { jobId: "job-alpha", attempts: [{
    id: 1, stage: "analyzing", status: "succeeded", startedAt, finishedAt: startedAt + 420,
    durationMs: 420, usage: { inputTokens: 128, outputTokens: 0 }, error: null,
  }, {
    id: 2, stage: "reviewing", status: "interrupted", startedAt: startedAt + 420, finishedAt: startedAt + 500,
    durationMs: null, usage: null, error: { code: "interrupted", message: "Worker 退出，评审中断。" },
  }] };
  let finishLate!: (result: Response) => void;
  const late = new Promise<Response>((resolve) => { finishLate = resolve; });
  const originalFetch = globalThis.fetch;
  const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(response(report))
    .mockResolvedValueOnce(response(null, 503))
    .mockReturnValueOnce(late)
    .mockResolvedValueOnce(response({ jobId: "job-beta", attempts: [] }));
  globalThis.fetch = fetchMock;

  try {
    render(<RequirementReviewPage />);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "查看执行记录" }));
    const records = within(screen.getByRole("region", { name: "后台评审执行记录" }));
    expect(records.getByRole("status")).toHaveTextContent("正在读取执行记录");
    expect(await records.findByText("420 毫秒")).toBeVisible();
    expect(records.getByText("128")).toBeVisible();
    expect(records.getByText("0")).toBeVisible();
    expect(records.getByText("已中断")).toBeVisible();
    expect(records.getByText("Worker 退出，评审中断。")).toBeVisible();
    expect(records.getAllByText("未记录")).toHaveLength(3);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/review-jobs/job-alpha/attempts");

    fireEvent.click(records.getByRole("button", { name: "刷新记录" }));
    expect(await records.findByRole("alert")).toHaveTextContent("暂时无法读取后台执行记录");
    fireEvent.click(records.getByRole("button", { name: "刷新记录" }));
    const previousRequest = fetchMock.mock.calls[2][1]?.signal;
    expect(previousRequest?.aborted).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "打开任务 任务B" }));
    expect(previousRequest?.aborted).toBe(true);
    expect(screen.queryByRole("region", { name: "后台评审执行记录" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "查看执行记录" }));
    expect(await screen.findByText("暂时没有执行记录。")).toBeVisible();
    expect(fetchMock.mock.calls[3][0]).toBe("/api/review-jobs/job-beta/attempts");
    await act(async () => finishLate(response(report)));
    expect(screen.getByText("暂时没有执行记录。")).toBeVisible();
    expect(screen.queryByText("Worker 退出，评审中断。")).not.toBeInTheDocument();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("cancels a queued backend review and retains its ID, attempt log and archive controls after reload", async () => {
  const current = { ...task("A"), versions: [], initialReviewJobId: "job-alpha" };
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: current.id, runs: [current] }));
  const response = (data: unknown) => ({ ok: true, status: 200, json: async () => data }) as Response;
  let confirmCancel!: (value: Response) => void;
  const originalFetch = globalThis.fetch;
  const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(response({ id: "job-alpha", status: "queued" }))
    .mockReturnValueOnce(new Promise((resolve) => { confirmCancel = resolve; }))
    .mockResolvedValueOnce(response({ jobId: "job-alpha", attempts: [] }));
  globalThis.fetch = fetchMock;

  try {
    const first = render(<RequirementReviewPage />);
    const cancel = await screen.findByRole("button", { name: "停止后台评审" });
    fireEvent.click(cancel);
    expect(cancel).toBeDisabled();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/review-jobs/job-alpha/cancel", expect.objectContaining({
      method: "POST", mode: "same-origin", signal: expect.any(AbortSignal),
    }));
    await act(async () => confirmCancel(response({ id: "job-alpha", status: "cancelled" })));
    expect(screen.getByRole("status")).toHaveTextContent("后台评审已停止");
    expect(screen.queryByRole("button", { name: "重试后台评审" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "归档任务" })).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    first.unmount();
    render(<RequirementReviewPage />);
    expect(screen.getByRole("status")).toHaveTextContent("后台评审已停止");
    expect(screen.getByText("job-alpha")).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "查看执行记录" }));
    expect(await screen.findByText("暂时没有执行记录。")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "归档任务" }));
    expect(screen.getByRole("button", { name: "恢复任务" })).toBeEnabled();
    expect(screen.getByText("job-alpha")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "新建需求" }));
    expect(screen.getByRole("heading", { name: "新建需求评审" })).toBeVisible();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("keeps a completed review returned by cancellation and ignores an older running response", async () => {
  const original = task("A");
  const current = { ...original, versions: [], initialReviewJobId: "job-alpha" };
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: current.id, runs: [current] }));
  const response = (data: unknown) => ({ ok: true, status: 200, json: async () => data }) as Response;
  const running = { id: "job-alpha", status: "running", stage: "reviewing" };
  let finishPoll!: (value: Response) => void;
  const originalFetch = globalThis.fetch;
  const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(response(running))
    .mockReturnValueOnce(new Promise((resolve) => { finishPoll = resolve; }))
    .mockResolvedValueOnce(response({ id: "job-alpha", status: "succeeded", version: original.versions[0] }));
  globalThis.fetch = fetchMock;

  try {
    render(<RequirementReviewPage />);
    const cancel = await screen.findByRole("button", { name: "停止后台评审" });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2), { timeout: 2000 });
    const olderRequest = fetchMock.mock.calls[1][1]?.signal;
    fireEvent.click(cancel);
    expect(await screen.findByRole("heading", { name: "评审意见" })).toBeVisible();
    expect(olderRequest?.aborted).toBe(true);
    await act(async () => finishPoll(response(running)));
    expect(screen.getByRole("heading", { name: "评审意见" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "停止后台评审" })).not.toBeInTheDocument();
    expect(screen.queryByText(/后台评审已停止/)).not.toBeInTheDocument();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("finds archived tasks by title and restores editing from their detail view", () => {
  const active = { ...task("A"), title: "UI 设计评审" };
  const archived = { ...task("B"), title: "API 需求评审", archived: true };
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: active.id, runs: [active, archived] }));
  render(<RequirementReviewPage />);

  expect(screen.queryByRole("button", { name: "打开任务 API 需求评审" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^已归档/ }));
  const search = screen.getByRole("searchbox", { name: "搜索任务标题" });
  fireEvent.change(search, { target: { value: "missing" } });
  expect(screen.getByText("没有匹配的任务。")).toBeVisible();
  fireEvent.change(search, { target: { value: " api " } });
  fireEvent.click(screen.getByRole("button", { name: "打开任务 API 需求评审" }));
  expect(screen.queryByLabelText("回答 Q1")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "确认交付" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "恢复任务" }));
  expect(screen.getByRole("button", { name: "打开任务 API 需求评审" })).toBeVisible();
  expect(screen.getByLabelText("回答 Q1")).toBeEnabled();
});

test("exports only visible failures from the title, archive, and progress filters while retaining archive totals", () => {
  const seeds = [
    { id: "A", title: "API 当前任务", archived: false, status: "failed" },
    { id: "B", title: "API 回归验证", archived: true, status: "failed" },
    { id: "C", title: "网页回归验证", archived: true, status: "failed" },
    { id: "D", title: "API 全部通过", archived: true, status: "passed" },
  ] as const;
  const runs = seeds.map(({ id, title, archived, status }) => {
    const run = task(id);
    run.title = title;
    run.archived = archived;
    run.approvedAt = "2026-11-27T07:00:00.000Z";
    run.versions[0].draft.questions = [];
    run.acceptanceResults = [{
      requirementId: "R1",
      status,
      note: "",
      ...(status === "failed" && { retestRequestedAt: "2026-11-27T08:00:00.000Z" }),
    }];
    return run;
  });
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  render(<RequirementReviewPage />);

  const list = within(screen.getByRole("region", { name: "需求任务" }));
  const progress = list.getByRole("combobox", { name: "验收进度" });
  expect(list.getByLabelText("验收进度", { exact: true })).toBe(progress);
  expect(progress).toHaveValue("all");
  fireEvent.click(list.getByRole("button", { name: "已归档 3" }));
  fireEvent.change(list.getByRole("searchbox", { name: "搜索任务标题" }), { target: { value: " api " } });
  fireEvent.change(progress, { target: { value: "retest" } });
  expect(list.getByRole("button", { name: "打开任务 API 回归验证" })).toBeVisible();
  expect(list.queryByRole("button", { name: "打开任务 API 当前任务" })).not.toBeInTheDocument();
  expect(list.queryByRole("button", { name: "打开任务 网页回归验证" })).not.toBeInTheDocument();
  expect(list.queryByRole("button", { name: "打开任务 API 全部通过" })).not.toBeInTheDocument();
  expect(list.getByRole("button", { name: "未归档 1" })).toBeVisible();
  expect(list.getByRole("button", { name: "已归档 3" })).toHaveAttribute("aria-pressed", "true");

  const exportIssues = list.getByRole("button", { name: "导出筛选问题清单" });
  expect(exportIssues).toBeEnabled();
  fireEvent.click(exportIssues);
  expect(downloadReviewFile).toHaveBeenCalledTimes(1);
  const [report, fileName, contentType] = jest.mocked(downloadReviewFile).mock.calls[0];
  expect(report).toContain("API 回归验证");
  expect(report).not.toContain("API 当前任务");
  expect(report).not.toContain("网页回归验证");
  expect(report).not.toContain("API 全部通过");
  expect(fileName).toMatch(/\.md$/);
  expect(contentType).toContain("text/markdown");

  fireEvent.change(progress, { target: { value: "ready" } });
  expect(list.getByRole("button", { name: "打开任务 API 全部通过" })).toBeVisible();
  expect(exportIssues).toBeDisabled();

  fireEvent.change(progress, { target: { value: "completed" } });
  expect(list.getByText("没有匹配的任务。")).toBeVisible();
  expect(exportIssues).toBeDisabled();
});

test("previews and exports selected completed tasks while direct download keeps the full filter scope", () => {
  const evidenceUrl = "https://evidence.example/api-report";
  const seeds = [
    { id: "A", title: "API 当前已验收", archived: false, completed: true },
    { id: "B", title: "API 当前待确认", archived: false, completed: false },
    { id: "C", title: "API 归档已验收", archived: true, completed: true },
    { id: "D", title: "网页归档已验收", archived: true, completed: true },
    { id: "E", title: "API 归档补充验收", archived: true, completed: true },
  ];
  const runs = seeds.map(({ id, title, archived, completed }) => {
    const run = task(id);
    run.title = title;
    run.archived = archived;
    run.approvedAt = "2026-11-27T07:00:00.000Z";
    run.versions[0].draft.questions = [];
    run.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "", evidenceUrl }];
    if (completed) run.acceptanceCompletedAt = "2026-11-27T08:00:00.000Z";
    return run;
  });
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  render(<RequirementReviewPage />);

  const list = within(screen.getByRole("region", { name: "需求任务" }));
  const exportBrief = list.getByRole("button", { name: "导出筛选交付简报" });
  const previewBrief = list.getByRole("button", { name: "预览筛选交付简报" });
  expect(exportBrief).toBeEnabled();
  fireEvent.click(exportBrief);
  expect(downloadReviewFile).toHaveBeenCalledTimes(1);
  const [activeBrief, fileName, type] = jest.mocked(downloadReviewFile).mock.calls[0];
  expect(activeBrief).toContain("API 当前已验收");
  expect(activeBrief).not.toContain("API 当前待确认");
  expect(activeBrief).not.toContain("API 归档已验收");
  expect(fileName).toMatch(/\.md$/);
  expect(type).toContain("text/markdown");

  const progress = list.getByRole("combobox", { name: "验收进度" });
  fireEvent.change(progress, { target: { value: "ready" } });
  expect(list.getByRole("button", { name: "打开任务 API 当前待确认" })).toBeVisible();
  expect(exportBrief).toBeDisabled();
  expect(previewBrief).toBeDisabled();

  fireEvent.click(list.getByRole("button", { name: "已归档 3" }));
  fireEvent.change(progress, { target: { value: "completed" } });
  fireEvent.change(list.getByRole("searchbox", { name: "搜索任务标题" }), { target: { value: " api " } });
  expect(exportBrief).toBeEnabled();
  fireEvent.click(exportBrief);
  expect(downloadReviewFile).toHaveBeenCalledTimes(2);
  const [archivedBrief] = jest.mocked(downloadReviewFile).mock.calls[1];
  expect(archivedBrief).toContain("API 归档已验收");
  expect(archivedBrief).toContain("API 归档补充验收");
  expect(archivedBrief).not.toContain("网页归档已验收");
  expect(archivedBrief).not.toContain("API 当前已验收");
  expect(archivedBrief).not.toContain(evidenceUrl);

  const savedWorkspace = localStorage.getItem(workspaceKey);
  fireEvent.click(previewBrief);
  const dialog = screen.getByRole("dialog", { name: "交付简报预览" });
  const preview = within(dialog);
  expect(preview.getByRole("region", { name: "交付简报 Markdown" }).textContent).toBe(archivedBrief);
  const includeEvidence = preview.getByRole("checkbox", { name: "附上验收证据链接" });
  expect(includeEvidence).not.toBeChecked();
  const firstTask = preview.getByRole("checkbox", { name: "API 归档已验收" });
  const secondTask = preview.getByRole("checkbox", { name: "API 归档补充验收" });
  const download = preview.getByRole("button", { name: "下载 Markdown" });
  expect(firstTask).toBeChecked();
  expect(secondTask).toBeChecked();
  expect(preview.queryByRole("checkbox", { name: "网页归档已验收" })).not.toBeInTheDocument();
  expect(downloadReviewFile).toHaveBeenCalledTimes(2);
  fireEvent.click(preview.getByRole("button", { name: "取消全选" }));
  expect(download).toBeDisabled();
  expect(preview.getByText("请至少选择一项任务。")).toBeVisible();
  fireEvent.click(firstTask);
  const selectedBrief = preview.getByRole("region", { name: "交付简报 Markdown" }).textContent;
  expect(selectedBrief).toContain("API 归档已验收");
  expect(selectedBrief).not.toContain("API 归档补充验收");
  fireEvent.click(download);
  expect(downloadReviewFile).toHaveBeenLastCalledWith(selectedBrief, fileName, type);
  fireEvent.click(includeEvidence);
  const briefWithEvidence = preview.getByRole("region", { name: "交付简报 Markdown" }).textContent;
  expect(briefWithEvidence).toContain("### 验收证据链接");
  expect(briefWithEvidence).toContain(evidenceUrl);
  expect(briefWithEvidence).not.toContain("API 归档补充验收");
  fireEvent.click(download);
  expect(downloadReviewFile).toHaveBeenLastCalledWith(briefWithEvidence, fileName, type);
  fireEvent.click(preview.getByRole("button", { name: "关闭预览" }));
  expect(screen.queryByRole("dialog", { name: "交付简报预览" })).not.toBeInTheDocument();
  expect(localStorage.getItem(workspaceKey)).toBe(savedWorkspace);
  fireEvent.click(previewBrief);
  const reopened = within(screen.getByRole("dialog", { name: "交付简报预览" }));
  expect(reopened.getByRole("checkbox", { name: "附上验收证据链接" })).not.toBeChecked();
  expect(reopened.getByRole("region", { name: "交付简报 Markdown" }).textContent).toBe(archivedBrief);
  fireEvent.click(reopened.getByRole("button", { name: "关闭预览" }));
  fireEvent.click(exportBrief);
  expect(downloadReviewFile).toHaveBeenLastCalledWith(archivedBrief, fileName, type);
});

test("switching tasks never carries an unsaved answer into another task's form", () => {
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs: [task("A"), task("B")] }));
  render(<RequirementReviewPage />);

  fireEvent.change(screen.getByLabelText("回答 Q1"), { target: { value: "每天5次" } });
  expect(screen.getByRole("button", { name: "保存 Q1 答复" })).toBeEnabled();

  fireEvent.click(screen.getByRole("button", { name: "打开任务 任务B" }));
  expect(screen.getByLabelText("回答 Q1")).toHaveValue("");
  expect(screen.getByRole("button", { name: "保存 Q1 答复" })).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "打开任务 任务A" }));
  expect(screen.getByLabelText("回答 Q1")).toHaveValue("");
  const save = screen.getByRole("button", { name: "保存 Q1 答复" });
  expect(save).toBeDisabled();
  fireEvent.click(save);

  const saved = JSON.parse(localStorage.getItem(workspaceKey)!) as { runs: RequirementReview[] };
  expect(saved.runs.map((run) => run.versions[0].draft.questions[0]))
    .toEqual([expect.objectContaining({ answer: "", status: "pending" }), expect.objectContaining({ answer: "", status: "pending" })]);
});

test("shows saved acceptance history newest first on an archived task", () => {
  const archived = task("A");
  archived.archived = true;
  archived.approvedAt = "2026-11-26T04:00:00.000Z";
  archived.versions[0].draft.questions = [];
  const recordedAt = "2026-11-27T07:00:00.000Z";
  archived.acceptanceResults = [{
    requirementId: "R1",
    status: "passed",
    note: "修复后已通过",
    recordedAt,
    history: [
      { status: "failed", note: "第一次加载失败" },
      { status: "failed", note: "刷新后仍未恢复", recordedAt: "2026-11-27T06:00:00.000Z" },
    ],
  }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: archived.id, runs: [archived] }));
  render(<RequirementReviewPage />);

  const checklist = screen.getByRole("region", { name: "验收清单" });
  expect(within(checklist).getByText("修复后已通过")).toBeVisible();
  expect(checklist.querySelector("time")).toHaveAttribute("datetime", recordedAt);
  expect(within(checklist).queryByLabelText("验收结果 R1")).not.toBeInTheDocument();

  const disclosure = within(checklist).getByText("复测记录");
  fireEvent.click(disclosure);
  const rows = within(disclosure.closest("details")!).getAllByRole("listitem");
  expect(rows[0]).toHaveTextContent("刷新后仍未恢复");
  expect(rows[1]).toHaveTextContent("第一次加载失败");
});

test("generates cases after approval, displays each under its requirement, and keeps them visible after archiving", async () => {
  const run = task("A");
  const draft = run.versions[0].draft;
  draft.questions = [];
  draft.requirements.push({ id: "R2", title: "刷新页面", rule: "保留计数", acceptance: "刷新后显示相同次数" });
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: run.id, runs: [run] }));
  jest.mocked(getAgentRelayConnection).mockReturnValueOnce({
    baseUrl: "https://relay.example",
    protocol: "responses",
    apiKey: "test-key",
    model: "acceptance-test-model",
  });
  jest.mocked(generateAcceptanceCases).mockResolvedValueOnce([
    { requirementId: "R1", scenario: "达到每日上限", steps: ["记满 5 次", "再次打卡"], expected: "提示已达上限" },
    { requirementId: "R2", scenario: "检查刷新后计数", steps: ["打卡后刷新"], expected: "次数不变" },
  ]);
  render(<RequirementReviewPage />);

  expect(screen.queryByRole("button", { name: "生成验收用例" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "确认交付" }));
  const generate = screen.getByRole("button", { name: "生成验收用例" });
  fireEvent.click(generate);
  expect(generate).toBeDisabled();
  expect(screen.getByText("验收用例 Agent 正在生成用例")).toBeVisible();

  const checklist = screen.getByRole("region", { name: "验收清单" });
  await within(checklist).findByRole("button", { name: "重新生成验收用例" });
  expect(within(checklist).getByText(/GPT 中转站 · acceptance-test-model/)).toBeVisible();
  const first = within(checklist).getByRole("heading", { name: /R1.*每日上限/ }).closest("li")!;
  const second = within(checklist).getByRole("heading", { name: /R2.*刷新页面/ }).closest("li")!;
  expect(within(first).getByRole("heading", { name: "达到每日上限" })).toBeVisible();
  expect(within(first).getByText("再次打卡")).toBeVisible();
  expect(within(first).getByText("提示已达上限")).toBeVisible();
  expect(within(first).queryByText("检查刷新后计数")).not.toBeInTheDocument();
  expect(within(second).getByRole("heading", { name: "检查刷新后计数" })).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "归档任务" }));
  expect(within(checklist).queryByRole("button", { name: /生成验收用例/ })).not.toBeInTheDocument();
  expect(within(checklist).getByRole("heading", { name: "达到每日上限" })).toBeVisible();
});

test("completes only selected ready tasks and keeps the active task available for withdrawal", () => {
  const runs = ["A", "B", "C", "D", "E"].map((id) => {
    const run = task(id);
    run.approvedAt = "2026-12-01T08:00:00.000Z";
    run.versions[0].draft.questions = [];
    if (id === "D") run.archived = true;
    if (id !== "E") run.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "已验证每日上限" }];
    return run;
  });
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  render(<RequirementReviewPage />);

  const list = within(screen.getByRole("region", { name: "需求任务" }));
  const progress = list.getByRole("combobox", { name: "验收进度" });
  expect(list.queryByRole("button", { name: "批量确认验收完成" })).not.toBeInTheDocument();
  fireEvent.change(progress, { target: { value: "ready" } });
  fireEvent.click(list.getByRole("button", { name: "已归档 1" }));
  expect(list.getByRole("button", { name: "打开任务 任务D" })).toBeVisible();
  expect(list.queryByRole("checkbox", { name: "选择验收 任务D" })).not.toBeInTheDocument();
  expect(list.queryByRole("button", { name: "批量确认验收完成" })).not.toBeInTheDocument();

  fireEvent.click(list.getByRole("button", { name: "未归档 4" }));
  const batch = list.getByRole("button", { name: "批量确认验收完成" });
  const selectAll = list.getByRole("button", { name: "全选当前筛选" });
  const clearSelection = list.getByRole("button", { name: "清空选择" });
  const beforeSelection = localStorage.getItem(workspaceKey);
  expect(batch).toBeDisabled();
  expect(clearSelection).toBeDisabled();
  expect(list.queryByRole("checkbox", { name: "选择验收 任务E" })).not.toBeInTheDocument();
  fireEvent.click(list.getByRole("checkbox", { name: "选择验收 任务C" }));
  const search = list.getByRole("searchbox", { name: "搜索任务标题" });
  fireEvent.change(search, { target: { value: "任务A" } });
  expect(batch).toBeDisabled();
  fireEvent.click(selectAll);
  expect(list.getByRole("checkbox", { name: "选择验收 任务A" })).toBeChecked();
  expect(list.getByText("已选 1 项")).toBeVisible();
  expect(selectAll).toBeDisabled();
  fireEvent.click(clearSelection);
  expect(batch).toBeDisabled();
  expect(localStorage.getItem(workspaceKey)).toBe(beforeSelection);
  fireEvent.change(search, { target: { value: "" } });
  expect(list.getByRole("checkbox", { name: "选择验收 任务C" })).not.toBeChecked();
  fireEvent.click(selectAll);
  expect(list.getByText("已选 3 项")).toBeVisible();
  fireEvent.click(list.getByRole("checkbox", { name: "选择验收 任务C" }));
  expect(list.getByText("已选 2 项")).toBeVisible();
  fireEvent.click(batch);

  const saved = JSON.parse(localStorage.getItem(workspaceKey)!) as { activeRunId: string; runs: RequirementReview[] };
  expect(saved.activeRunId).toBe("A");
  expect(saved.runs.map(({ acceptanceCompletedAt }) => Boolean(acceptanceCompletedAt))).toEqual([true, true, false, false, false]);
  expect(saved.runs[0].acceptanceResults).toEqual(runs[0].acceptanceResults);
  expect(list.getByRole("button", { name: "打开任务 任务C" })).toBeVisible();
  expect(batch).toBeDisabled();
  const checklist = within(screen.getByRole("region", { name: "验收清单" }));
  expect(checklist.getByRole("status")).toHaveTextContent("验收已完成");
  fireEvent.click(checklist.getByRole("button", { name: "撤回验收确认" }));
  expect(list.getByRole("checkbox", { name: "选择验收 任务A" })).not.toBeChecked();
  expect(checklist.getByLabelText("验收结果 R1")).toHaveValue("passed");
});

test("requires saved passing results to complete acceptance and restores editing after withdrawal", () => {
  const run = task("A");
  run.approvedAt = "2026-11-27T07:00:00.000Z";
  run.versions[0].draft.questions = [];
  run.acceptancePlan = {
    model: DEFAULT_REVIEW_MODELS.reviewer,
    cases: [{ requirementId: "R1", scenario: "检查每日上限", steps: ["达到上限后打卡"], expected: "提示已达上限" }],
  };
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: run.id, runs: [run] }));
  render(<RequirementReviewPage />);

  const checklist = screen.getByRole("region", { name: "验收清单" });
  const taskList = within(screen.getByRole("region", { name: "需求任务" }));
  const progress = taskList.getByRole("combobox", { name: "验收进度" });
  const taskButton = taskList.getByRole("button", { name: "打开任务 任务A" });
  expect(taskButton).toHaveTextContent(REVIEW_TASK_ACCEPTANCE_LABELS.pending);
  const complete = within(checklist).getByRole("button", { name: "确认验收完成" });
  expect(complete).toBeDisabled();
  expect(within(checklist).getByText("全部条目通过后可确认验收完成")).toBeVisible();

  fireEvent.change(within(checklist).getByLabelText("验收结果 R1"), { target: { value: "failed" } });
  fireEvent.change(within(checklist).getByLabelText("验收备注 R1"), { target: { value: "首次超限时仍可打卡" } });
  fireEvent.click(within(checklist).getByRole("button", { name: "保存 R1 验收记录" }));
  expect(complete).toBeDisabled();
  expect(taskButton).toHaveTextContent(REVIEW_TASK_ACCEPTANCE_LABELS.repair);

  fireEvent.change(within(checklist).getByLabelText("验收结果 R1"), { target: { value: "passed" } });
  fireEvent.change(within(checklist).getByLabelText("验收备注 R1"), { target: { value: "修复后已提示达到上限" } });
  expect(complete).toBeDisabled();
  fireEvent.click(within(checklist).getByRole("button", { name: "保存 R1 验收记录" }));
  expect(complete).toBeEnabled();
  expect(taskButton).toHaveTextContent(REVIEW_TASK_ACCEPTANCE_LABELS.ready);
  fireEvent.change(progress, { target: { value: "ready" } });
  fireEvent.click(complete);

  expect(taskList.queryByRole("button", { name: "打开任务 任务A" })).not.toBeInTheDocument();
  expect(taskList.getByText("没有匹配的任务。")).toBeVisible();
  const status = within(checklist).getByRole("status");
  expect(status).toHaveTextContent("验收已完成");
  fireEvent.change(progress, { target: { value: "completed" } });
  const completedTask = taskList.getByRole("button", { name: "打开任务 任务A" });
  expect(completedTask).toHaveTextContent(REVIEW_TASK_ACCEPTANCE_LABELS.completed);
  expect(completedTask).toHaveAttribute("aria-current", "true");
  const saved = JSON.parse(localStorage.getItem(workspaceKey)!) as { runs: RequirementReview[] };
  expect(status.querySelector("time")).toHaveAttribute("datetime", saved.runs[0].acceptanceCompletedAt);
  expect(within(checklist).queryByLabelText("验收结果 R1")).not.toBeInTheDocument();
  expect(within(checklist).queryByRole("button", { name: "重新生成验收用例" })).not.toBeInTheDocument();
  expect(within(checklist).getByRole("heading", { name: "检查每日上限" })).toBeVisible();
  expect(within(checklist).getByText("修复后已提示达到上限")).toBeVisible();
  fireEvent.click(within(checklist).getByText("复测记录"));
  expect(within(checklist).getByText("首次超限时仍可打卡")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "归档任务" }));
  expect(within(checklist).getByRole("status")).toHaveTextContent("验收已完成");
  expect(within(checklist).queryByRole("button", { name: "撤回验收确认" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "恢复任务" }));
  fireEvent.click(within(checklist).getByRole("button", { name: "撤回验收确认" }));
  expect(within(checklist).queryByRole("status")).not.toBeInTheDocument();
  expect(within(checklist).getByLabelText("验收结果 R1")).toHaveValue("passed");
  expect(within(checklist).getByRole("button", { name: "重新生成验收用例" })).toBeEnabled();
});

test("filters by saved failures without clearing unsaved acceptance inputs or changing counts", () => {
  const run = task("A");
  run.approvedAt = "2026-11-27T07:00:00.000Z";
  run.versions[0].draft.questions = [];
  run.versions[0].draft.requirements.push({ id: "R2", title: "刷新页面", rule: "保留次数", acceptance: "显示原次数" });
  run.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "首次超限时仍可打卡" }];
  const second = task("B");
  second.approvedAt = run.approvedAt;
  second.versions[0].draft.questions = [];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: run.id, runs: [run, second] }));
  render(<RequirementReviewPage />);

  const checklist = within(screen.getByRole("region", { name: "验收清单" }));
  const pendingStatus = checklist.getByLabelText("验收结果 R2");
  const pendingNote = checklist.getByLabelText("验收备注 R2");
  fireEvent.change(pendingStatus, { target: { value: "failed" } });
  fireEvent.change(pendingNote, { target: { value: "尚未保存的备注" } });
  const filter = checklist.getByRole("button", { name: "仅看未通过" });
  fireEvent.click(filter);
  expect(filter).toHaveAttribute("aria-pressed", "true");
  expect(pendingNote).not.toBeVisible();
  expect(checklist.getByLabelText("验收结果 R1")).toBeVisible();
  expect(checklist.getByText("待验收 1 项")).toBeVisible();
  expect(checklist.getByText("未通过 1 项")).toBeVisible();

  fireEvent.click(filter);
  expect(filter).toHaveAttribute("aria-pressed", "false");
  expect(pendingStatus).toHaveValue("failed");
  expect(pendingNote).toBeVisible();
  expect(pendingNote).toHaveValue("尚未保存的备注");

  fireEvent.click(filter);
  fireEvent.change(checklist.getByLabelText("验收结果 R1"), { target: { value: "passed" } });
  fireEvent.click(checklist.getByRole("button", { name: "保存 R1 验收记录" }));
  expect(checklist.getByText("当前没有未通过的验收项。")).toBeVisible();
  expect(checklist.getByRole("button", { name: "导出问题清单" })).toBeDisabled();
  expect(checklist.getByRole("button", { name: "确认验收完成" })).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "打开任务 任务B" }));
  const nextChecklist = within(screen.getByRole("region", { name: "验收清单" }));
  expect(nextChecklist.getByRole("button", { name: "仅看未通过" })).toHaveAttribute("aria-pressed", "false");
  expect(nextChecklist.getByLabelText("验收结果 R1")).toBeVisible();
});

test("edits repair notes independently on saved failures and preserves them in read-only retest history", () => {
  const run = task("A");
  run.approvedAt = "2026-11-27T07:00:00.000Z";
  run.versions[0].draft.questions = [];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: run.id, runs: [run] }));
  render(<RequirementReviewPage />);

  const checklist = within(screen.getByRole("region", { name: "验收清单" }));
  expect(checklist.queryByLabelText("修复说明 R1")).not.toBeInTheDocument();
  fireEvent.change(checklist.getByLabelText("验收结果 R1"), { target: { value: "failed" } });
  expect(checklist.queryByLabelText("修复说明 R1")).not.toBeInTheDocument();
  fireEvent.click(checklist.getByRole("button", { name: "保存 R1 验收记录" }));
  expect(checklist.getByLabelText("修复说明 R1")).toBeEnabled();

  fireEvent.change(checklist.getByLabelText("验收结果 R1"), { target: { value: "passed" } });
  fireEvent.change(checklist.getByLabelText("验收备注 R1"), { target: { value: "尚未保存的复测备注" } });
  const saveRepair = (note: string) => {
    fireEvent.change(checklist.getByLabelText("修复说明 R1"), { target: { value: note } });
    fireEvent.click(checklist.getByRole("button", { name: "保存 R1 修复说明" }));
  };
  saveRepair("  修复了刷新后的计数恢复  ");
  expect(checklist.getByLabelText("修复说明 R1")).toHaveValue("修复了刷新后的计数恢复");
  expect(checklist.getByLabelText("验收结果 R1")).toHaveValue("passed");
  expect(checklist.getByLabelText("验收备注 R1")).toHaveValue("尚未保存的复测备注");
  const saved = JSON.parse(localStorage.getItem(workspaceKey)!) as { runs: RequirementReview[] };
  expect(saved.runs[0].acceptanceResults?.[0]).toMatchObject({
    status: "failed", note: "", repairNote: "修复了刷新后的计数恢复",
  });

  saveRepair("  ");
  expect(checklist.getByLabelText("修复说明 R1")).toHaveValue("");
  saveRepair("修复了刷新后的计数恢复");
  fireEvent.click(screen.getByRole("button", { name: "归档任务" }));
  expect(checklist.queryByLabelText("修复说明 R1")).not.toBeInTheDocument();
  expect(checklist.getByText("修复了刷新后的计数恢复")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "恢复任务" }));
  expect(checklist.getByLabelText("修复说明 R1")).toHaveValue("修复了刷新后的计数恢复");
  fireEvent.change(checklist.getByLabelText("验收结果 R1"), { target: { value: "passed" } });
  fireEvent.click(checklist.getByRole("button", { name: "保存 R1 验收记录" }));

  expect(checklist.queryByLabelText("修复说明 R1")).not.toBeInTheDocument();
  const history = checklist.getByText("复测记录");
  fireEvent.click(history);
  const details = within(history.closest("details")!);
  expect(details.getByText("修复说明")).toBeVisible();
  expect(details.getByText("修复了刷新后的计数恢复")).toBeVisible();
});

test("saves a changed repair note and hands off the failed requirement without submitting the result draft", async () => {
  const run = task("A");
  run.approvedAt = "2026-11-27T07:00:00.000Z";
  run.versions[0].draft.questions = [];
  run.acceptanceResults = [{
    requirementId: "R1", status: "failed", note: "刷新后次数变化", repairNote: "既有修复说明",
  }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: run.id, runs: [run] }));
  jest.mocked(getAgentRelayConnection).mockReturnValueOnce({
    baseUrl: "https://relay.example", protocol: "responses", apiKey: "test-key", model: "handoff-test-model",
  });
  jest.mocked(generateAcceptanceCases).mockResolvedValueOnce([
    { requirementId: "R1", scenario: "刷新读取次数", steps: ["刷新查看次数"], expected: "次数保持一致" },
  ]);
  render(<RequirementReviewPage />);

  const checklist = within(screen.getByRole("region", { name: "验收清单" }));
  const combinedName = "保存说明并交接 R1 复测";
  const combined = checklist.getByRole("button", { name: combinedName });
  const repairInput = checklist.getByLabelText("修复说明 R1");
  expect(combined).toHaveAttribute("type", "button");
  expect(combined).toBeDisabled();
  fireEvent.change(repairInput, { target: { value: "  " } });
  expect(combined).toBeDisabled();
  expect(checklist.getByRole("button", { name: "保存 R1 修复说明" })).toHaveAttribute("type", "submit");
  fireEvent.change(repairInput, { target: { value: "  重新校验恢复的次数  " } });
  fireEvent.change(checklist.getByLabelText("验收结果 R1"), { target: { value: "passed" } });
  fireEvent.change(checklist.getByLabelText("验收备注 R1"), { target: { value: "尚未保存的验收备注" } });
  expect(combined).toBeEnabled();
  expect(checklist.getByRole("button", { name: "标记 R1 待复测" })).toBeEnabled();
  expect(screen.getByText("待修复队列")).toBeVisible();
  const persistedAttempt = () => {
    const saved = JSON.parse(localStorage.getItem(workspaceKey)!) as { runs: RequirementReview[] };
    return saved.runs[0].acceptanceResults?.[0];
  };
  expect(persistedAttempt()).toHaveProperty("repairNote", "既有修复说明");
  expect(persistedAttempt()).not.toHaveProperty("retestRequestedAt");

  fireEvent.click(checklist.getByRole("button", { name: "生成验收用例" }));
  expect(combined).toBeDisabled();
  await checklist.findByRole("button", { name: "重新生成验收用例" });
  expect(combined).toBeEnabled();
  fireEvent.click(combined);

  expect(persistedAttempt()).toMatchObject({
    status: "failed", note: "刷新后次数变化", repairNote: "重新校验恢复的次数", retestRequestedAt: expect.any(String),
  });
  expect(checklist.getByLabelText("验收结果 R1")).toHaveValue("passed");
  expect(checklist.getByLabelText("验收备注 R1")).toHaveValue("尚未保存的验收备注");
  expect(checklist.queryByRole("button", { name: combinedName })).not.toBeInTheDocument();
  expect(checklist.getByRole("button", { name: "保存 R1 修复说明" })).toBeVisible();
  expect(screen.queryByText("待修复队列")).not.toBeInTheDocument();
  expect(screen.getByText("待复测队列")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "归档任务" }));
  expect(checklist.queryByRole("button", { name: combinedName })).not.toBeInTheDocument();
  expect(checklist.getByText("重新校验恢复的次数")).toBeVisible();
});

test("marks and withdraws retest handoffs without dropping drafts and keeps the recorded handoff in history", () => {
  const run = task("A");
  run.approvedAt = "2026-11-27T07:00:00.000Z";
  run.versions[0].draft.questions = [];
  run.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "刷新后次数变化" }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: run.id, runs: [run] }));
  render(<RequirementReviewPage />);

  const list = within(screen.getByRole("region", { name: "需求任务" }));
  fireEvent.change(list.getByRole("combobox", { name: "验收进度" }), { target: { value: "repair" } });
  expect(list.getByRole("button", { name: "打开任务 任务A" })).toHaveTextContent("待修复");
  const checklist = within(screen.getByRole("region", { name: "验收清单" }));
  expect(checklist.queryByRole("button", { name: "生成 R1 复测建议" })).not.toBeInTheDocument();
  const result = checklist.getByLabelText("验收结果 R1");
  const remarks = checklist.getByLabelText("验收备注 R1");
  const repair = checklist.getByLabelText("修复说明 R1");
  fireEvent.change(result, { target: { value: "passed" } });
  fireEvent.change(remarks, { target: { value: "暂未保存的验收备注" } });
  fireEvent.change(repair, { target: { value: "暂未保存的修复说明" } });

  fireEvent.click(checklist.getByRole("button", { name: "标记 R1 待复测" }));
  expect(list.getByText("没有匹配的任务。")).toBeVisible();
  expect(checklist.getByText("待复测")).toBeVisible();
  expect(result).toBeVisible();
  expect(result).toHaveValue("passed");
  expect(remarks).toHaveValue("暂未保存的验收备注");
  expect(repair).toHaveValue("暂未保存的修复说明");
  fireEvent.click(checklist.getByRole("button", { name: "撤回 R1 复测交接" }));
  expect(list.getByRole("button", { name: "打开任务 任务A" })).toHaveTextContent("待修复");
  expect(checklist.queryByText("复测交接于")).not.toBeInTheDocument();

  fireEvent.change(result, { target: { value: "failed" } });
  fireEvent.change(remarks, { target: { value: "刷新后次数变化" } });
  expect(checklist.getByRole("button", { name: "保存 R1 验收记录" })).toBeDisabled();
  fireEvent.click(checklist.getByRole("button", { name: "标记 R1 待复测" }));
  const saved = JSON.parse(localStorage.getItem(workspaceKey)!) as { runs: RequirementReview[] };
  const handoffTime = saved.runs[0].acceptanceResults?.[0].retestRequestedAt;
  expect(checklist.getByText("复测交接于").querySelector("time")).toHaveAttribute("datetime", handoffTime);
  fireEvent.click(screen.getByRole("button", { name: "归档任务" }));
  expect(checklist.queryByRole("button", { name: "撤回 R1 复测交接" })).not.toBeInTheDocument();
  expect(checklist.getByText("复测交接于")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "恢复任务" }));

  const saveRetest = checklist.getByRole("button", { name: "保存 R1 复测结果" });
  expect(saveRetest).toBeEnabled();
  fireEvent.click(saveRetest);
  expect(checklist.getByText("待修复")).toBeVisible();
  const history = checklist.getByText("复测记录");
  fireEvent.click(history);
  const details = within(history.closest("details")!);
  expect(details.getByText("复测交接于").querySelector("time")).toHaveAttribute("datetime", handoffTime);
});

test("opens and focuses the queued requirement across tasks and removes it after retest", () => {
  const current = task("A");
  const waiting = task("B");
  for (const run of [current, waiting]) {
    run.approvedAt = "2026-11-27T07:00:00.000Z";
    run.versions[0].draft.questions = [];
  }
  waiting.versions[0].draft.requirements.push({
    id: "R2", title: "刷新后保留次数", rule: "刷新时保留次数", acceptance: "显示刷新前次数",
  });
  const handoffTime = "2026-11-27T08:00:00.000Z";
  waiting.acceptanceResults = [{
    requirementId: "R2", status: "failed", note: "刷新后次数变化", retestRequestedAt: handoffTime,
  }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: current.id, runs: [current, waiting] }));
  render(<RequirementReviewPage />);

  const tasks = within(screen.getByRole("region", { name: "需求任务" }));
  fireEvent.change(tasks.getByRole("combobox", { name: "验收进度" }), { target: { value: "pending" } });
  expect(tasks.queryByRole("button", { name: "打开任务 任务B" })).not.toBeInTheDocument();
  const disclosure = screen.getByText("待复测队列");
  expect(disclosure).toHaveTextContent("1 项");
  fireEvent.click(disclosure);
  const queueAction = screen.getByRole("button", { name: "复测 任务B R2 刷新后保留次数" });
  expect(queueAction.querySelector("time")).toHaveAttribute("datetime", handoffTime);
  fireEvent.click(queueAction);

  const checklist = within(screen.getByRole("region", { name: "验收清单" }));
  const row = checklist.getByRole("heading", { name: /R2.*刷新后保留次数/ }).closest("li")!;
  expect(row).toHaveFocus();
  const remarks = within(row).getByLabelText("验收备注 R2");
  remarks.focus();
  fireEvent.change(remarks, { target: { value: "复测确认次数保留" } });
  expect(remarks).toHaveFocus();
  fireEvent.click(queueAction);
  expect(row).toHaveFocus();
  expect(remarks).toHaveValue("复测确认次数保留");

  fireEvent.change(within(row).getByLabelText("验收结果 R2"), { target: { value: "passed" } });
  fireEvent.click(within(row).getByRole("button", { name: "保存 R2 复测结果" }));
  expect(screen.queryByText("待复测队列")).not.toBeInTheDocument();
});

test("opens repair items across tasks and moves them between queues after handoff, withdrawal, and archiving", () => {
  const current = task("A");
  const needsRepair = task("B");
  for (const run of [current, needsRepair]) {
    run.approvedAt = "2026-11-27T07:00:00.000Z";
    run.versions[0].draft.questions = [];
  }
  needsRepair.versions[0].draft.requirements.push({
    id: "R2", title: "刷新后保留次数", rule: "刷新时保留次数", acceptance: "显示刷新前次数",
  });
  needsRepair.acceptanceResults = [{ requirementId: "R2", status: "failed", note: "刷新后次数变化" }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: current.id, runs: [current, needsRepair] }));
  render(<RequirementReviewPage />);

  const tasks = within(screen.getByRole("region", { name: "需求任务" }));
  fireEvent.change(tasks.getByRole("combobox", { name: "验收进度" }), { target: { value: "pending" } });
  expect(tasks.queryByRole("button", { name: "打开任务 任务B" })).not.toBeInTheDocument();
  const repairQueue = screen.getByText("待修复队列");
  expect(repairQueue).toHaveTextContent("1 项");
  fireEvent.click(repairQueue);
  const openRepair = screen.getByRole("button", { name: "修复 任务B R2 刷新后保留次数" });
  expect(openRepair.querySelector("time")).not.toBeInTheDocument();
  fireEvent.click(openRepair);

  const checklist = within(screen.getByRole("region", { name: "验收清单" }));
  const row = checklist.getByRole("heading", { name: /R2.*刷新后保留次数/ }).closest("li")!;
  expect(row).toHaveFocus();
  const repairDraft = within(row).getByLabelText("修复说明 R2");
  fireEvent.change(repairDraft, { target: { value: "暂未保存的修复草稿" } });
  fireEvent.click(within(row).getByRole("button", { name: "标记 R2 待复测" }));

  expect(screen.queryByText("待修复队列")).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("待复测队列"));
  fireEvent.click(screen.getByRole("button", { name: "复测 任务B R2 刷新后保留次数" }));
  expect(row).toHaveFocus();
  expect(repairDraft).toHaveValue("暂未保存的修复草稿");

  fireEvent.click(within(row).getByRole("button", { name: "撤回 R2 复测交接" }));
  expect(screen.getByText("待修复队列")).toBeVisible();
  expect(screen.queryByText("待复测队列")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "归档任务" }));
  expect(screen.queryByText("待修复队列")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "恢复任务" }));
  expect(screen.getByText("待修复队列")).toBeVisible();
});

test("hands off only selected repair rows, including the same requirement ID across tasks", () => {
  const runs = [task("A"), task("B"), task("C")];
  for (const run of runs) {
    run.approvedAt = "2026-11-27T07:00:00.000Z";
    run.versions[0].draft.questions = [];
    run.acceptanceResults = [{ requirementId: "R1", status: "failed", note: run.title }];
  }
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  render(<RequirementReviewPage />);

  const repairSummary = screen.getByText("待修复队列");
  fireEvent.click(repairSummary);
  const repair = within(repairSummary.closest("details")!);
  const handoff = repair.getByRole("button", { name: "批量交接复测" });
  const first = repair.getByRole("checkbox", { name: "选择修复 任务A R1 每日上限" });
  const second = repair.getByRole("checkbox", { name: "选择修复 任务B R1 每日上限" });
  const third = repair.getByRole("checkbox", { name: "选择修复 任务C R1 每日上限" });
  expect(handoff).toBeDisabled();
  fireEvent.click(first);
  expect(second).not.toBeChecked();
  fireEvent.click(second);
  expect(repair.getByText("已选 2 项")).toBeVisible();
  expect(third).not.toBeChecked();

  fireEvent.click(repair.getByRole("button", { name: "修复 任务B R1 每日上限" }));
  const checklist = within(screen.getByRole("region", { name: "验收清单" }));
  expect(checklist.getByRole("heading", { name: /R1.*每日上限/ }).closest("li")).toHaveFocus();
  expect(checklist.getByLabelText("验收备注 R1")).toHaveValue("任务B");
  expect(second).toBeChecked();
  fireEvent.click(handoff);

  expect(repair.getAllByRole("checkbox")).toEqual([third]);
  expect(repair.getByText("已选 0 项")).toBeVisible();
  expect(handoff).toBeDisabled();
  const retestSummary = screen.getByText("待复测队列");
  fireEvent.click(retestSummary);
  const retest = within(retestSummary.closest("details")!);
  expect(retest.getByRole("button", { name: "复测 任务A R1 每日上限" })).toBeVisible();
  expect(retest.getByRole("button", { name: "复测 任务B R1 每日上限" })).toBeVisible();
  expect(retest.queryByRole("button", { name: "复测 任务C R1 每日上限" })).not.toBeInTheDocument();
  expect(retest.getAllByRole("checkbox")).toHaveLength(2);
  expect(retest.getByRole("checkbox", { name: "选择复测 任务A R1 每日上限" })).not.toBeChecked();
  expect(retest.getByRole("checkbox", { name: "选择复测 任务B R1 每日上限" })).not.toBeChecked();
});

test("shows a batch conflict alongside the action and preserves the remaining repair rows", () => {
  const runs = [task("A"), task("B")];
  for (const run of runs) {
    run.approvedAt = "2026-11-27T07:00:00.000Z";
    run.versions[0].draft.questions = [];
    run.acceptanceResults = [{ requirementId: "R1", status: "failed", note: run.title }];
  }
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  render(<RequirementReviewPage />);

  const repairSummary = screen.getByText("待修复队列");
  fireEvent.click(repairSummary);
  const repair = within(repairSummary.closest("details")!);
  fireEvent.click(repair.getByRole("checkbox", { name: "选择修复 任务A R1 每日上限" }));
  fireEvent.click(repair.getByRole("checkbox", { name: "选择修复 任务B R1 每日上限" }));
  runs[1].archived = true;
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  fireEvent.click(repair.getByRole("button", { name: "批量交接复测" }));

  expect(repair.getByRole("alert")).toHaveTextContent("所选验收记录已变更，请核对后重新勾选。");
  expect(repair.getByRole("button", { name: "修复 任务A R1 每日上限" })).toBeVisible();
  expect(screen.queryByText("待复测队列")).not.toBeInTheDocument();
});

test("shows retest drafts in the queue and saves only the results selected in the draft filter", () => {
  const runs = [task("A"), task("B"), task("C"), task("D")];
  for (const run of runs) {
    run.versions[0].draft.questions = [];
    run.approvedAt = "2026-12-01T08:00:00.000Z";
    run.acceptanceResults = [{
      requirementId: "R1", status: "failed", note: "原失败备注", retestRequestedAt: "2026-12-01T09:00:00.000Z",
    }];
  }
  const first = runs[0].acceptanceResults![0];
  first.retestAdvice = { model: DEFAULT_REVIEW_MODELS.reviewer, steps: ["提交请求"], expected: "拒绝超限打卡" };
  first.retestDraft = { status: "passed", note: "复测通过", evidenceUrl: "https://reports.example/retest" };
  runs[1].acceptanceResults![0].retestDraft = { status: "failed", note: "仍未通过" };
  runs[3].acceptanceResults![0].retestDraft = { status: "pending", note: "待补充结果" };
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  render(<RequirementReviewPage />);

  const summary = screen.getByText("待复测队列");
  fireEvent.click(summary);
  const queue = within(summary.closest("details")!);
  const filter = queue.getByRole("combobox", { name: "复测进度筛选" });
  const rowName = (id: string) => `复测 任务${id} R1 每日上限`;
  const draftName = (id: string) => `选择复测草稿 任务${id} R1 每日上限`;
  expect(queue.getByRole("button", { name: rowName("A") })).toHaveAccessibleDescription("已有建议 已完成 0/1 步 复测草稿 · 通过");
  expect(queue.getByRole("button", { name: rowName("B") })).toHaveAccessibleDescription("复测草稿 · 未通过");
  expect(queue.queryByRole("checkbox", { name: draftName("A") })).not.toBeInTheDocument();

  fireEvent.click(queue.getByRole("checkbox", { name: "选择复测 任务B R1 每日上限" }));
  fireEvent.change(filter, { target: { value: "drafts" } });
  const save = queue.getByRole("button", { name: "批量保存复测结果" });
  expect(save).toBeDisabled();
  expect(queue.queryByRole("button", { name: "批量生成复测建议" })).not.toBeInTheDocument();
  expect(queue.queryByRole("button", { name: rowName("C") })).not.toBeInTheDocument();
  expect(queue.getByRole("button", { name: rowName("D") })).toHaveAccessibleDescription("复测草稿 · 待验收");
  const firstDraft = queue.getByRole("checkbox", { name: draftName("A") });
  expect(firstDraft).toHaveAccessibleDescription("已有建议 已完成 0/1 步 复测草稿 · 通过");
  fireEvent.click(firstDraft);
  fireEvent.click(queue.getByRole("checkbox", { name: draftName("B") }));
  fireEvent.click(save);

  expect(queue.queryByRole("button", { name: rowName("A") })).not.toBeInTheDocument();
  expect(queue.queryByRole("button", { name: rowName("B") })).not.toBeInTheDocument();
  expect(queue.getByRole("checkbox", { name: draftName("D") })).not.toBeChecked();
  const stored = JSON.parse(localStorage.getItem(workspaceKey)!);
  expect(stored.activeRunId).toBe("A");
  expect(stored.runs[0].acceptanceResults[0]).toMatchObject({ status: "passed", note: "复测通过", evidenceUrl: "https://reports.example/retest" });
  expect(stored.runs[1].acceptanceResults[0]).toMatchObject({ status: "failed", note: "仍未通过" });
  expect(stored.runs[1].acceptanceResults[0]).not.toHaveProperty("retestDraft");
  expect(stored.runs[2]).toEqual(runs[2]);
  expect(stored.runs[3]).toEqual(runs[3]);
});

test("generates advice for selected retest rows, shows batch results, and keeps failed rows selected", async () => {
  const runs = [task("A"), task("B"), task("C"), task("D")];
  for (const run of runs) {
    run.approvedAt = "2026-11-27T07:00:00.000Z";
    run.versions[0].draft.questions = [];
    run.acceptanceResults = [{
      requirementId: "R1", status: "failed", note: run.title, retestRequestedAt: "2026-11-27T08:00:00.000Z",
    }];
  }
  runs[2].acceptanceResults![0].retestAdvice = {
    model: DEFAULT_REVIEW_MODELS.reviewer, steps: ["保留这条建议"], expected: "已有结果",
  };
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  jest.mocked(getAgentRelayConnection).mockReturnValueOnce({
    baseUrl: "https://relay.example", protocol: "responses", apiKey: "test-key", model: "retest-test-model",
  });
  jest.mocked(generateRetestAdvice).mockClear()
    .mockResolvedValueOnce({ steps: ["刷新后读取次数"], expected: "次数保持一致" })
    .mockRejectedValueOnce(new Error("测试请求失败"));
  render(<RequirementReviewPage />);

  const summary = screen.getByText("待复测队列");
  fireEvent.click(summary);
  const queue = within(summary.closest("details")!);
  const generate = queue.getByRole("button", { name: "批量生成复测建议" });
  const first = queue.getByRole("checkbox", { name: "选择复测 任务A R1 每日上限" });
  const second = queue.getByRole("checkbox", { name: "选择复测 任务B R1 每日上限" });
  expect(generate).toBeDisabled();
  const existing = queue.getByRole("button", { name: "复测 任务C R1 每日上限" });
  expect(existing).toHaveTextContent("已有建议");
  expect(existing).toHaveAccessibleDescription("已有建议 已完成 0/1 步");
  expect(queue.queryByRole("checkbox", { name: "选择复测 任务C R1 每日上限" })).not.toBeInTheDocument();

  fireEvent.click(first);
  fireEvent.click(second);
  expect(queue.getByText("已选 2 项")).toBeVisible();
  fireEvent.click(generate);
  expect(generate).toBeDisabled();
  expect(second).toBeDisabled();
  expect(queue.getByRole("combobox", { name: "复测进度筛选" })).toBeDisabled();
  expect(queue.getByRole("button", { name: "导出筛选复测单" })).toBeDisabled();
  expect(queue.getByRole("status")).toHaveTextContent("已处理 0/2 项");

  expect(await queue.findByText(/已处理 2\/2 项/)).toHaveTextContent("已生成 1 项 · 已跳过 0 项 · 失败 1 项");
  expect(jest.mocked(generateRetestAdvice).mock.calls.map(([item]) => item.note)).toEqual(["任务A", "任务B"]);
  expect(queue.getByRole("button", { name: "复测 任务A R1 每日上限" })).toHaveTextContent("已有建议");
  expect(first).not.toBeInTheDocument();
  expect(second).toBeChecked();
  expect(queue.getByRole("checkbox", { name: "选择复测 任务D R1 每日上限" })).not.toBeChecked();
  expect(generate).toBeEnabled();

  fireEvent.click(generate);
  expect(await queue.findByRole("alert")).toHaveTextContent("请填写 OpenAI API Key。");
  expect(second).toBeChecked();
});

test("filters the retest queue by step progress and keeps actual acceptance results independent", () => {
  const runs = [task("A"), task("B"), task("C")];
  for (const run of runs) {
    run.approvedAt = "2026-11-27T07:00:00.000Z";
    run.versions[0].draft.questions = [];
    run.acceptanceResults = [{
      requirementId: "R1", status: "failed", note: run.title, retestRequestedAt: "2026-11-27T08:00:00.000Z",
    }];
  }
  const advice = { model: DEFAULT_REVIEW_MODELS.reviewer, steps: ["检查记录", "刷新页面"], expected: "记录保持一致" };
  runs[1].acceptanceResults![0].retestAdvice = advice;
  runs[1].acceptanceResults![0].retestCompletedSteps = [0];
  runs[2].acceptanceResults![0].retestAdvice = advice;
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  render(<RequirementReviewPage />);

  const summary = screen.getByText("待复测队列");
  fireEvent.click(summary);
  const queue = within(summary.closest("details")!);
  const filter = queue.getByRole("combobox", { name: "复测进度筛选" });
  const name = (id: string) => `复测 任务${id} R1 每日上限`;
  const generate = queue.getByRole("button", { name: "批量生成复测建议" });
  expect(filter).toHaveValue("all");
  expect(queue.getByRole("button", { name: name("B") })).toHaveAccessibleDescription("已有建议 已完成 1/2 步");
  expect(queue.getByRole("button", { name: name("C") })).toHaveAccessibleDescription("已有建议 已完成 0/2 步");

  fireEvent.change(filter, { target: { value: "needs-advice" } });
  expect(summary).toHaveTextContent("3 项");
  expect(queue.queryByRole("button", { name: name("B") })).not.toBeInTheDocument();
  expect(queue.queryByRole("button", { name: name("C") })).not.toBeInTheDocument();
  fireEvent.click(queue.getByRole("checkbox", { name: `选择${name("A")}` }));
  expect(generate).toBeEnabled();

  fireEvent.change(filter, { target: { value: "complete" } });
  expect(filter).toBeEnabled();
  expect(queue.getByText("没有匹配的复测条目。")).toBeVisible();
  expect(generate).toBeDisabled();

  fireEvent.change(filter, { target: { value: "incomplete" } });
  expect(queue.queryByRole("button", { name: name("A") })).not.toBeInTheDocument();
  expect(queue.getByRole("button", { name: name("C") })).toBeVisible();
  fireEvent.click(queue.getByRole("button", { name: name("B") }));
  const checklist = within(screen.getByRole("region", { name: "验收清单" }));
  expect(checklist.getByRole("heading", { name: /R1.*每日上限/ }).closest("li")).toHaveFocus();
  const lastStep = checklist.getByRole("checkbox", { name: "完成第 2 步 R1" });
  fireEvent.click(lastStep);
  expect(queue.queryByRole("button", { name: name("B") })).not.toBeInTheDocument();
  expect(checklist.getByLabelText("验收结果 R1")).toHaveValue("failed");

  fireEvent.change(filter, { target: { value: "complete" } });
  expect(queue.getByRole("button", { name: name("B") })).toHaveAccessibleDescription("已有建议 已完成 2/2 步");
  expect(queue.queryByRole("button", { name: name("C") })).not.toBeInTheDocument();
  fireEvent.change(filter, { target: { value: "needs-advice" } });
  expect(queue.getByRole("checkbox", { name: `选择${name("A")}` })).not.toBeChecked();
});

test("downloads the filtered retest execution sheet in queue order without changing the view", () => {
  const runs = [task("A"), task("B"), task("C"), task("D")];
  const handoffHours = [9, 8, 7];
  for (const [index, run] of runs.entries()) {
    run.approvedAt = "2026-11-27T06:00:00.000Z";
    run.versions[0].draft.questions = [];
    run.acceptanceResults = [{
      requirementId: "R1", status: "failed", note: "次数有误",
      ...(index < handoffHours.length && { retestRequestedAt: `2026-11-27T0${handoffHours[index]}:00:00.000Z` }),
    }];
  }
  runs[1].acceptanceResults![0].retestAdvice = {
    model: DEFAULT_REVIEW_MODELS.reviewer, steps: ["检查记录", "刷新页面"], expected: "记录保持一致",
  };
  runs[1].acceptanceResults![0].retestCompletedSteps = [0];
  runs[2].archived = true;
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  render(<RequirementReviewPage />);

  const repairSummary = screen.getByText("待修复队列");
  fireEvent.click(repairSummary);
  expect(within(repairSummary.closest("details")!).queryByRole("button", { name: "导出筛选复测单" })).not.toBeInTheDocument();

  const summary = screen.getByText("待复测队列");
  fireEvent.click(summary);
  const queue = within(summary.closest("details")!);
  const filter = queue.getByRole("combobox", { name: "复测进度筛选" });
  const download = queue.getByRole("button", { name: "导出筛选复测单" });
  const selected = queue.getByRole("checkbox", { name: "选择复测 任务A R1 每日上限" });
  const headings = (report: string) => report.match(/^## .+$/gm);

  fireEvent.click(selected);
  fireEvent.click(download);
  const [allRows, fileName, contentType] = jest.mocked(downloadReviewFile).mock.calls[0];
  expect(allRows).toContain("# 复测执行单");
  expect(headings(allRows)).toEqual(["## 任务B · R1 每日上限", "## 任务A · R1 每日上限"]);
  expect(fileName).toBe("复测执行单.md");
  expect(contentType).toContain("text/markdown");
  expect(selected).toBeChecked();
  expect(filter).toHaveValue("all");

  fireEvent.change(filter, { target: { value: "incomplete" } });
  fireEvent.click(download);
  const [filteredRows] = jest.mocked(downloadReviewFile).mock.calls[1];
  expect(headings(filteredRows)).toEqual(["## 任务B · R1 每日上限"]);
  expect(filter).toHaveValue("incomplete");

  fireEvent.change(filter, { target: { value: "complete" } });
  expect(download).toBeDisabled();
  fireEvent.click(download);
  expect(downloadReviewFile).toHaveBeenCalledTimes(2);
});

test("tracks generated retest steps and preserves their completion in retest history", async () => {
  const run = task("A");
  run.approvedAt = "2026-11-27T07:00:00.000Z";
  run.versions[0].draft.questions = [];
  run.acceptanceResults = [{
    requirementId: "R1", status: "failed", note: "刷新后次数变化", retestRequestedAt: "2026-11-27T08:00:00.000Z",
  }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: run.id, runs: [run] }));
  jest.mocked(getAgentRelayConnection).mockReturnValueOnce({
    baseUrl: "https://relay.example", protocol: "responses", apiKey: "test-key", model: "retest-test-model",
  });
  jest.mocked(generateRetestAdvice).mockResolvedValueOnce({
    steps: ["记录当前次数", "刷新后读取次数"], expected: "两次读取的次数相同",
  });
  render(<RequirementReviewPage />);

  const checklist = within(screen.getByRole("region", { name: "验收清单" }));
  fireEvent.change(checklist.getByLabelText("验收结果 R1"), { target: { value: "passed" } });
  fireEvent.change(checklist.getByLabelText("验收备注 R1"), { target: { value: "本轮备注草稿" } });
  fireEvent.change(checklist.getByLabelText("修复说明 R1"), { target: { value: "本轮修复草稿" } });
  fireEvent.change(checklist.getByLabelText("证据链接 R1"), { target: { value: "https://example.test/retest.png" } });
  const generate = checklist.getByRole("button", { name: "生成 R1 复测建议" });
  fireEvent.click(generate);
  expect(generate).toBeDisabled();
  expect(screen.getByText("复测建议 Agent 正在生成建议")).toBeVisible();

  const suggestion = await checklist.findByRole("region", { name: "复测建议 R1" });
  expect(within(suggestion).getAllByRole("listitem").map((step) => step.textContent))
    .toEqual(["记录当前次数", "刷新后读取次数"]);
  expect(within(suggestion).getByText("两次读取的次数相同")).toBeVisible();
  expect(within(suggestion).getByText(/GPT 中转站 · retest-test-model/)).toBeVisible();
  expect(checklist.getByRole("button", { name: "重新生成 R1 复测建议" })).toBeEnabled();
  const firstStep = within(suggestion).getByRole("checkbox", { name: "完成第 1 步 R1" });
  const secondStep = within(suggestion).getByRole("checkbox", { name: "完成第 2 步 R1" });
  expect(within(suggestion).getByText("已完成 0/2 步")).toBeVisible();
  fireEvent.click(firstStep);
  fireEvent.click(secondStep);
  fireEvent.click(secondStep);
  expect(firstStep).toBeChecked();
  expect(secondStep).not.toBeChecked();
  expect(within(suggestion).getByText("已完成 1/2 步")).toBeVisible();
  const stored = JSON.parse(localStorage.getItem(workspaceKey)!) as { runs: RequirementReview[] };
  expect(stored.runs[0].acceptanceResults?.[0]).toMatchObject({
    status: "failed",
    note: "刷新后次数变化",
    retestCompletedSteps: [0],
  });
  expect(checklist.getByLabelText("验收结果 R1")).toHaveValue("passed");
  expect(checklist.getByLabelText("验收备注 R1")).toHaveValue("本轮备注草稿");
  expect(checklist.getByLabelText("修复说明 R1")).toHaveValue("本轮修复草稿");
  expect(checklist.getByLabelText("证据链接 R1")).toHaveValue("https://example.test/retest.png");

  fireEvent.click(screen.getByRole("button", { name: "归档任务" }));
  expect(checklist.getByRole("region", { name: "复测建议 R1" })).toBeVisible();
  expect(firstStep).toBeDisabled();
  expect(firstStep).toBeChecked();
  expect(checklist.queryByRole("button", { name: "重新生成 R1 复测建议" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "恢复任务" }));
  expect(firstStep).toBeEnabled();
  fireEvent.click(checklist.getByRole("button", { name: "保存 R1 复测结果" }));

  expect(checklist.queryByRole("region", { name: "复测建议 R1" })).not.toBeInTheDocument();
  fireEvent.click(checklist.getByText("复测记录"));
  const archivedSuggestion = within(checklist.getByRole("region", { name: "复测记录中的复测建议 R1" }));
  expect(archivedSuggestion.getByText("两次读取的次数相同")).toBeVisible();
  expect(archivedSuggestion.getByText("已完成 1/2 步")).toBeVisible();
  const historicalStep = archivedSuggestion.getByRole("checkbox", { name: "完成第 1 步 R1" });
  expect(historicalStep).toBeChecked();
  expect(historicalStep).toBeDisabled();
});

test("generates a plain-text delivery summary after completion and preserves it after regeneration fails", async () => {
  const run = task("A");
  run.approvedAt = "2026-11-27T07:00:00.000Z";
  run.versions[0].draft.questions = [];
  run.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "达到上限后拒绝新增打卡" }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: run.id, runs: [run] }));
  const relay = {
    baseUrl: "https://relay.example", protocol: "responses" as const, apiKey: "test-key", model: "summary-test-model",
  };
  jest.mocked(getAgentRelayConnection).mockReturnValueOnce(relay).mockReturnValueOnce(relay);
  const summary = "每日上限已通过验收。\n已确认 <strong>超限拒绝</strong> 行为。";
  jest.mocked(generateAcceptanceSummary).mockResolvedValueOnce(summary).mockRejectedValueOnce(new Error("生成摘要失败"));
  render(<RequirementReviewPage />);

  expect(screen.queryByRole("button", { name: "生成验收交付摘要" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "确认验收完成" }));
  const section = within(screen.getByRole("region", { name: "验收交付摘要" }));
  const generate = section.getByRole("button", { name: "生成验收交付摘要" });
  const exportBrief = screen.getByRole("button", { name: "导出筛选交付简报" });
  expect(exportBrief).toBeEnabled();
  fireEvent.click(generate);
  expect(generate).toBeDisabled();
  expect(exportBrief).toBeDisabled();
  expect(screen.getByText("验收交付摘要 Agent 正在生成摘要")).toBeVisible();

  const displayed = await section.findByText(/每日上限已通过验收/);
  expect(displayed.textContent).toBe(summary);
  expect(displayed.querySelector("strong")).not.toBeInTheDocument();
  expect(section.getByText(/GPT 中转站 · summary-test-model/)).toBeVisible();
  expect(exportBrief).toBeEnabled();
  fireEvent.click(section.getByRole("button", { name: "重新生成验收交付摘要" }));
  expect(displayed).toBeVisible();
  expect(await screen.findByRole("alert")).toHaveTextContent("生成摘要失败");
  expect(displayed.textContent).toBe(summary);

  fireEvent.click(screen.getByRole("button", { name: "归档任务" }));
  expect(section.getByText(/每日上限已通过验收/)).toBeVisible();
  expect(section.queryByRole("button", { name: "重新生成验收交付摘要" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "恢复任务" }));
  fireEvent.click(screen.getByRole("button", { name: "撤回验收确认" }));
  expect(screen.queryByRole("region", { name: "验收交付摘要" })).not.toBeInTheDocument();
});

test("previews each saved summary batch while failed tasks can be retried", async () => {
  const runs = ["A", "B", "C", "D", "E", "F"].map((id) => {
    const run = task(id);
    run.approvedAt = "2026-12-01T08:00:00.000Z";
    run.versions[0].draft.questions = [];
    run.acceptanceResults = [{ requirementId: "R1", status: "passed", note: `已核对 ${run.title}` }];
    if (id !== "F") run.acceptanceCompletedAt = "2026-12-01T10:00:00.000Z";
    if (id === "C") run.acceptanceSummary = { model: DEFAULT_REVIEW_MODELS.reviewer, text: "已有摘要。" };
    if (id === "E") run.archived = true;
    return run;
  });
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  const relay = {
    baseUrl: "https://relay.example", protocol: "responses" as const, apiKey: "test-key", model: "batch-summary-test-model",
  };
  jest.mocked(getAgentRelayConnection).mockReturnValueOnce(relay);
  jest.mocked(generateAcceptanceSummary).mockClear()
    .mockResolvedValueOnce("任务A 已通过验收。")
    .mockRejectedValueOnce(new Error("测试请求失败"));
  render(<RequirementReviewPage />);

  const list = within(screen.getByRole("region", { name: "需求任务" }));
  const filter = list.getByRole("combobox", { name: "验收进度" });
  const search = list.getByRole("searchbox", { name: "搜索任务标题" });
  const buttonName = "批量生成验收交付摘要";
  const batchPreviewName = "预览本批交付简报";
  expect(list.queryByRole("button", { name: buttonName })).not.toBeInTheDocument();
  expect(list.queryByRole("button", { name: batchPreviewName })).not.toBeInTheDocument();
  fireEvent.change(filter, { target: { value: "completed" } });
  expect(list.getByRole("button", { name: "打开任务 任务C" })).toHaveTextContent("已有交付摘要");
  fireEvent.click(list.getByRole("button", { name: "全选当前筛选" }));
  expect(list.getByText("已选 3 项")).toBeVisible();
  expect(list.queryByRole("checkbox", { name: "选择生成验收摘要 任务C" })).not.toBeInTheDocument();
  expect(generateAcceptanceSummary).not.toHaveBeenCalled();
  fireEvent.click(list.getByRole("button", { name: "清空选择" }));
  fireEvent.change(filter, { target: { value: "summary-missing" } });
  fireEvent.click(list.getByRole("button", { name: "已归档 1" }));
  expect(list.getByRole("button", { name: "打开任务 任务E" })).toBeVisible();
  expect(list.queryByRole("button", { name: buttonName })).not.toBeInTheDocument();
  fireEvent.click(list.getByRole("button", { name: "未归档 5" }));

  const generate = list.getByRole("button", { name: buttonName });
  const first = list.getByRole("checkbox", { name: "选择生成验收摘要 任务A" });
  const second = list.getByRole("checkbox", { name: "选择生成验收摘要 任务B" });
  expect(generate).toBeDisabled();
  expect(list.queryByRole("button", { name: "打开任务 任务C" })).not.toBeInTheDocument();
  expect(list.queryByRole("button", { name: "打开任务 任务F" })).not.toBeInTheDocument();
  expect(list.queryByRole("checkbox", { name: "选择生成验收摘要 任务F" })).not.toBeInTheDocument();

  const selectAll = list.getByRole("button", { name: "全选当前筛选" });
  const clearSelection = list.getByRole("button", { name: "清空选择" });
  fireEvent.click(selectAll);
  expect(first).toBeChecked();
  expect(second).toBeChecked();
  fireEvent.click(list.getByRole("checkbox", { name: "选择生成验收摘要 任务D" }));
  expect(list.getByText("已选 2 项")).toBeVisible();
  fireEvent.click(generate);
  expect(generate).toBeDisabled();
  expect(second).toBeDisabled();
  expect(selectAll).toBeDisabled();
  expect(clearSelection).toBeDisabled();
  expect(list.getByRole("button", { name: "导出筛选交付简报" })).toBeDisabled();
  expect(list.getByRole("status")).toHaveTextContent("已处理 0/2 项");
  fireEvent.click(list.getByText("查看本批任务结果"));
  const batchRows = within(list.getByRole("list", { name: "本批任务结果" }));
  expect(batchRows.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["任务A正在生成", "任务B未开始"]);

  expect(await list.findByText(/已处理 2\/2 项/)).toHaveTextContent("已生成 1 项 · 已跳过 0 项 · 失败 1 项");
  expect(batchRows.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["任务A已保存", "任务B生成失败"]);
  expect(list.queryByRole("button", { name: "打开任务 任务A" })).not.toBeInTheDocument();
  expect(first).not.toBeInTheDocument();
  expect(second).toBeChecked();
  expect(list.getByRole("checkbox", { name: "选择生成验收摘要 任务D" })).not.toBeChecked();
  fireEvent.change(search, { target: { value: "任务B" } });
  fireEvent.click(list.getByRole("button", { name: batchPreviewName }));
  const firstPreview = within(screen.getByRole("dialog", { name: "交付简报预览" }));
  const firstMarkdown = firstPreview.getByRole("region", { name: "交付简报 Markdown" }).textContent;
  expect(firstMarkdown).toContain("任务A 已通过验收。");
  expect(firstMarkdown).not.toContain("任务B");
  expect(firstMarkdown).not.toContain("已有摘要。");
  expect(downloadReviewFile).not.toHaveBeenCalled();
  fireEvent.click(firstPreview.getByRole("button", { name: "下载 Markdown" }));
  expect(downloadReviewFile).toHaveBeenLastCalledWith(firstMarkdown, "验收交付简报.md", "text/markdown;charset=utf-8");
  fireEvent.click(firstPreview.getByRole("button", { name: "关闭预览" }));
  fireEvent.change(search, { target: { value: "" } });
  fireEvent.change(list.getByRole("combobox", { name: "本批任务状态" }), { target: { value: "failed" } });

  fireEvent.click(generate);
  expect(await list.findByRole("alert")).toHaveTextContent("请填写 OpenAI API Key。");
  expect(list.queryByText("查看本批任务结果")).not.toBeInTheDocument();
  expect(second).toBeChecked();
  jest.mocked(getAgentRelayConnection).mockReturnValueOnce(relay);
  jest.mocked(generateAcceptanceSummary).mockResolvedValueOnce("任务B 已通过验收。");
  fireEvent.click(generate);

  expect(await list.findByText(/已处理 1\/1 项/)).toHaveTextContent("已生成 1 项 · 已跳过 0 项 · 失败 0 项");
  fireEvent.click(list.getByText("查看本批任务结果"));
  expect(list.getByRole("combobox", { name: "本批任务状态" })).toHaveValue("all");
  expect(within(list.getByRole("list", { name: "本批任务结果" })).getByRole("listitem")).toHaveTextContent("任务B已保存");
  fireEvent.click(list.getByRole("button", { name: batchPreviewName }));
  const retryPreview = within(screen.getByRole("dialog", { name: "交付简报预览" }));
  const retryMarkdown = retryPreview.getByRole("region", { name: "交付简报 Markdown" }).textContent;
  expect(retryMarkdown).toContain("任务B 已通过验收。");
  expect(retryMarkdown).not.toContain("任务A");
  fireEvent.click(retryPreview.getByRole("button", { name: "关闭预览" }));
  expect(jest.mocked(generateAcceptanceSummary).mock.calls.map(([input]) => input.title)).toEqual(["任务A", "任务B", "任务B"]);
  const saved = JSON.parse(localStorage.getItem(workspaceKey)!) as { activeRunId: string; runs: RequirementReview[] };
  expect(saved.activeRunId).toBe("A");
  expect(saved.runs.map(({ acceptanceSummary }) => acceptanceSummary?.text)).toEqual([
    "任务A 已通过验收。", "任务B 已通过验收。", "已有摘要。", undefined, undefined, undefined,
  ]);
  expect(list.queryByRole("button", { name: "打开任务 任务B" })).not.toBeInTheDocument();
  fireEvent.change(filter, { target: { value: "summary-ready" } });
  expect(list.getByRole("button", { name: "打开任务 任务A" })).toHaveTextContent("已有交付摘要");
  expect(list.getByRole("button", { name: "打开任务 任务B" })).toHaveTextContent("已有交付摘要");
  expect(list.getByRole("button", { name: "打开任务 任务C" })).toHaveTextContent("已有交付摘要");
  expect(list.queryByRole("button", { name: buttonName })).not.toBeInTheDocument();
  expect(list.queryByRole("button", { name: "打开任务 任务D" })).not.toBeInTheDocument();
  fireEvent.change(search, { target: { value: "任务B" } });
  fireEvent.click(list.getByRole("button", { name: "导出筛选交付简报" }));
  const [markdown] = jest.mocked(downloadReviewFile).mock.calls[1];
  expect(markdown).toContain("任务B 已通过验收。");
  expect(markdown).not.toContain("任务A");
  expect(markdown).not.toContain("任务C");
});

test("continues the visible unstarted tasks while retaining the original summary batch", async () => {
  const runs = ["A", "B", "C"].map((id) => {
    const run = task(id);
    run.versions[0].draft.questions = [];
    run.approvedAt = "2026-12-01T08:00:00.000Z";
    run.acceptanceCompletedAt = "2026-12-01T10:00:00.000Z";
    run.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "已核对" }];
    return run;
  });
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  const relay = { baseUrl: "https://relay.example", protocol: "responses" as const, apiKey: "test-key", model: "test-summary" };
  jest.mocked(getAgentRelayConnection).mockReturnValueOnce(relay);
  let finishFirst!: (summary: string) => void;
  const firstResponse = new Promise<string>((resolve) => { finishFirst = resolve; });
  jest.mocked(generateAcceptanceSummary).mockReset()
    .mockReturnValueOnce(firstResponse)
    .mockResolvedValueOnce("任务B 已通过验收。")
    .mockResolvedValueOnce("任务C 已通过验收。");
  render(<RequirementReviewPage />);

  const list = within(screen.getByRole("region", { name: "需求任务" }));
  const search = list.getByRole("searchbox", { name: "搜索任务标题" });
  const continueButton = () => list.getByRole("button", { name: /^继续本批未开始项/ });
  const batchRows = () => within(list.getByRole("list", { name: "本批任务结果" }))
    .getAllByRole("listitem").map((row) => row.textContent);
  const stopName = "完成当前项后停止";
  const generateName = "批量生成验收交付摘要";
  fireEvent.change(list.getByRole("combobox", { name: "验收进度" }), { target: { value: "summary-missing" } });
  expect(list.queryByRole("button", { name: stopName })).not.toBeInTheDocument();
  fireEvent.click(list.getByRole("button", { name: "全选当前筛选" }));
  fireEvent.click(list.getByRole("button", { name: generateName }));
  fireEvent.click(list.getByText("查看本批任务结果"));
  fireEvent.click(list.getByRole("button", { name: stopName }));
  expect(list.getByRole("button", { name: "等待当前项结束" })).toBeDisabled();
  expect(generateAcceptanceSummary).toHaveBeenCalledTimes(1);

  await act(async () => finishFirst("任务A 已通过验收。"));
  expect(list.getByRole("status")).toHaveTextContent("已处理 1/3 项 · 已生成 1 项 · 已跳过 0 项 · 失败 0 项 · 已停止 · 未开始 2 项");
  expect(batchRows()).toEqual(["任务A已保存", "任务B未开始", "任务C未开始"]);
  expect(list.queryByRole("button", { name: stopName })).not.toBeInTheDocument();
  expect(list.getByRole("button", { name: "预览本批交付简报" })).toBeEnabled();
  expect(list.getByRole("checkbox", { name: "选择生成验收摘要 任务B" })).toBeChecked();
  expect(list.getByRole("checkbox", { name: "选择生成验收摘要 任务C" })).toBeChecked();
  expect(generateAcceptanceSummary).toHaveBeenCalledTimes(1);

  fireEvent.change(search, { target: { value: "任务A" } });
  expect(continueButton()).toBeDisabled();
  fireEvent.change(search, { target: { value: "任务B" } });
  expect(continueButton()).toHaveTextContent("（1）");
  expect(list.getByRole("checkbox", { name: "选择生成验收摘要 任务B" })).not.toBeChecked();
  fireEvent.click(continueButton());
  expect(await list.findByRole("alert")).toHaveTextContent("请填写 OpenAI API Key。");
  expect(batchRows()).toEqual(["任务A已保存", "任务B未开始", "任务C未开始"]);
  expect(list.getByRole("button", { name: "预览本批交付简报" })).toBeEnabled();
  expect(generateAcceptanceSummary).toHaveBeenCalledTimes(1);

  jest.mocked(getAgentRelayConnection).mockReturnValueOnce(relay).mockReturnValueOnce(relay);
  fireEvent.click(continueButton());
  expect(await list.findByText(/已处理 2\/3 项/)).toHaveTextContent("已生成 2 项 · 已跳过 0 项 · 失败 0 项 · 已停止 · 未开始 1 项");
  expect(batchRows()).toEqual(["任务A已保存", "任务B已保存", "任务C未开始"]);
  expect(continueButton()).toBeDisabled();
  fireEvent.change(search, { target: { value: "" } });
  fireEvent.click(continueButton());
  const completedProgress = await list.findByText(/已处理 3\/3 项/);
  expect(completedProgress).toHaveTextContent("已生成 3 项 · 已跳过 0 项 · 失败 0 项");
  expect(completedProgress).not.toHaveTextContent("未开始");
  expect(list.queryByRole("button", { name: /^继续本批未开始项/ })).not.toBeInTheDocument();
  expect(batchRows()).toEqual(["任务A已保存", "任务B已保存", "任务C已保存"]);
  expect(jest.mocked(generateAcceptanceSummary).mock.calls.map(([input]) => input.title)).toEqual(["任务A", "任务B", "任务C"]);
  fireEvent.click(list.getByRole("button", { name: "预览本批交付简报" }));
  const preview = within(screen.getByRole("dialog", { name: "交付简报预览" }));
  const markdown = preview.getByRole("region", { name: "交付简报 Markdown" }).textContent;
  for (const run of runs) expect(markdown).toContain(run.title + " 已通过验收。");
});

test("filters batch results without narrowing exports, retries or continuations", async () => {
  const runs = ["A", "B", "C"].map((id) => {
    const run = task(id);
    run.versions[0].draft.questions = [];
    run.approvedAt = "2026-12-01T08:00:00.000Z";
    run.acceptanceCompletedAt = "2026-12-01T10:00:00.000Z";
    run.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "已核对" }];
    return run;
  });
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs }));
  const relay = { baseUrl: "https://relay.example", protocol: "responses" as const, apiKey: "test-key", model: "test-summary" };
  jest.mocked(getAgentRelayConnection).mockReturnValueOnce(relay);
  let failSecond!: (failure: Error) => void;
  const secondResponse = new Promise<string>((_resolve, reject) => { failSecond = reject; });
  jest.mocked(generateAcceptanceSummary).mockReset()
    .mockResolvedValueOnce("任务A 已通过验收。")
    .mockReturnValueOnce(secondResponse);
  render(<RequirementReviewPage />);

  const list = within(screen.getByRole("region", { name: "需求任务" }));
  const search = list.getByRole("searchbox", { name: "搜索任务标题" });
  const retry = () => list.getByRole("button", { name: /^重试本批失败项/ });
  const batchResults = () => within(list.getByRole("list", { name: "本批任务结果" }));
  const row = (name: string) => batchResults().getByText(name, { exact: true }).closest("li");
  fireEvent.change(list.getByRole("combobox", { name: "验收进度" }), { target: { value: "summary-missing" } });
  fireEvent.click(list.getByRole("button", { name: "全选当前筛选" }));
  fireEvent.click(list.getByRole("button", { name: "批量生成验收交付摘要" }));
  fireEvent.click(list.getByText("查看本批任务结果"));
  await list.findByText(/已处理 1\/3 项/);
  expect(row("任务B")).toHaveTextContent("正在生成");
  const statusFilter = list.getByRole("combobox", { name: "本批任务状态" });
  expect(statusFilter).toHaveValue("all");
  fireEvent.change(statusFilter, { target: { value: "running" } });
  expect(batchResults().getByRole("listitem")).toHaveTextContent("任务B正在生成");
  expect(list.getByText("显示 1/3 项")).toBeVisible();
  const downloadDetails = list.getByRole("button", { name: "下载本批任务明细" });
  expect(downloadDetails).toBeDisabled();
  fireEvent.click(list.getByRole("button", { name: "完成当前项后停止" }));
  await act(async () => failSecond(new Error("模拟模型失败")));
  expect(list.getByText("当前状态没有匹配的任务。")).toBeVisible();
  fireEvent.change(statusFilter, { target: { value: "all" } });
  expect(row("任务B")).toHaveTextContent("生成失败");
  expect(row("任务C")).toHaveTextContent("未开始");

  fireEvent.change(statusFilter, { target: { value: "failed" } });
  expect(batchResults().getByRole("listitem")).toHaveTextContent("任务B生成失败");
  fireEvent.change(search, { target: { value: "任务C" } });
  expect(retry()).toBeDisabled();
  fireEvent.click(downloadDetails);
  const [report, fileName, mediaType] = jest.mocked(downloadReviewFile).mock.calls[0];
  expect(fileName).toBe("批量验收摘要任务明细.md");
  expect(mediaType).toBe("text/markdown;charset=utf-8");
  expect(report).toContain("共 3 项 · 已保存 1 项 · 已跳过 0 项 · 生成失败 1 项 · 未开始 1 项");
  expect(report).toContain("- 任务A · 任务编号 A · 已保存\n- 任务B · 任务编号 B · 生成失败\n- 任务C · 任务编号 C · 未开始");
  expect(report).not.toMatch(/已通过验收|模拟模型失败|已核对/);
  fireEvent.change(search, { target: { value: "" } });
  expect(list.getByRole("checkbox", { name: "选择生成验收摘要 任务B" })).not.toBeChecked();
  const pending = list.getByRole("checkbox", { name: "选择生成验收摘要 任务C" });
  expect(pending).toBeChecked();
  fireEvent.click(retry());
  expect(await list.findByRole("alert")).toHaveTextContent("请填写 OpenAI API Key。");
  expect(row("任务B")).toHaveTextContent("生成失败");
  expect(list.getByRole("button", { name: "预览本批交付简报" })).toBeEnabled();
  expect(retry()).toBeEnabled();
  expect(generateAcceptanceSummary).toHaveBeenCalledTimes(2);

  jest.mocked(getAgentRelayConnection).mockReturnValueOnce(relay);
  jest.mocked(generateAcceptanceSummary).mockResolvedValueOnce("任务B 已通过验收。");
  fireEvent.click(retry());
  expect(await list.findByText(/已处理 2\/3 项/)).toHaveTextContent("已生成 2 项 · 已跳过 0 项 · 失败 0 项 · 已停止 · 未开始 1 项");
  expect(statusFilter).toHaveValue("failed");
  expect(list.getByText("当前状态没有匹配的任务。")).toBeVisible();
  fireEvent.change(statusFilter, { target: { value: "saved" } });
  expect(batchResults().getAllByRole("listitem").map((item) => item.textContent))
    .toEqual(["任务A已保存", "任务B已保存"]);
  fireEvent.click(downloadDetails);
  const [updatedReport] = jest.mocked(downloadReviewFile).mock.calls[1];
  expect(updatedReport).toContain("共 3 项 · 已保存 2 项 · 已跳过 0 项 · 生成失败 0 项 · 未开始 1 项");
  expect(updatedReport).toContain("- 任务B · 任务编号 B · 已保存\n- 任务C · 任务编号 C · 未开始");
  expect(pending).toBeChecked();
  expect(jest.mocked(generateAcceptanceSummary).mock.calls.map(([input]) => input.title)).toEqual(["任务A", "任务B", "任务B"]);
  fireEvent.click(list.getByRole("button", { name: "预览本批交付简报" }));
  const preview = within(screen.getByRole("dialog", { name: "交付简报预览" }));
  const markdown = preview.getByRole("region", { name: "交付简报 Markdown" });
  expect(markdown).toHaveTextContent("任务A 已通过验收。");
  expect(markdown).toHaveTextContent("任务B 已通过验收。");
  expect(markdown).not.toHaveTextContent("任务C");
  fireEvent.click(preview.getByRole("button", { name: "关闭预览" }));

  jest.mocked(getAgentRelayConnection).mockReturnValueOnce(relay);
  jest.mocked(generateAcceptanceSummary).mockResolvedValueOnce("任务C 已通过验收。");
  fireEvent.click(list.getByRole("button", { name: /^继续本批未开始项/ }));
  expect(await list.findByText(/已处理 3\/3 项/)).toHaveTextContent("已生成 3 项 · 已跳过 0 项 · 失败 0 项");
  expect(statusFilter).toHaveValue("saved");
  expect(batchResults().getAllByRole("listitem").map((item) => item.textContent))
    .toEqual(["任务A已保存", "任务B已保存", "任务C已保存"]);
  expect(jest.mocked(generateAcceptanceSummary).mock.calls.map(([input]) => input.title)).toEqual(["任务A", "任务B", "任务B", "任务C"]);
});

test("keeps restored batch results accessible across filters and supports returning from tasks", async () => {
  const runs = ["A", "B", "C"].map((id) => {
    const run = task(id);
    run.versions[0].draft.questions = [];
    run.approvedAt = "2026-12-01T08:00:00.000Z";
    run.acceptanceCompletedAt = "2026-12-01T10:00:00.000Z";
    run.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "已核对" }];
    return run;
  });
  const [first, second, archived] = runs;
  const target = getReviewAcceptanceSummaryTarget(first)!;
  const summary = { model: DEFAULT_REVIEW_MODELS.reviewer, text: "已恢复的甲项摘要" };
  first.acceptanceSummary = summary;
  archived.archived = true;
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: first.id, runs }));
  writeAcceptanceSummaryBatchCheckpoint({
    items: [
      { taskId: first.id, title: first.title, status: "saved" },
      { taskId: second.id, title: second.title, status: "queued" },
      { taskId: archived.id, title: archived.title, status: "skipped" },
      { taskId: "removed-task", title: "原批已移除任务", status: "skipped" },
    ],
    savedSummaries: [captureSavedBatchSummary(target, summary)],
  });
  const beforeModelCalls = jest.mocked(generateAcceptanceSummary).mock.calls.length;
  render(<RequirementReviewPage />);

  const list = within(screen.getByRole("region", { name: "需求任务" }));
  const filter = list.getByRole("combobox", { name: "验收进度" });
  const search = list.getByRole("searchbox", { name: "搜索任务标题" });
  const batchPreview = list.getByRole("button", { name: "预览本批交付简报" });
  const batchSummary = list.getByText("查看本批任务结果");
  const batchDetails = batchSummary.closest("details");
  const returnButton = { name: "返回本批任务结果" };
  expect(filter).toHaveValue("all");
  expect(screen.queryByRole("button", returnButton)).not.toBeInTheDocument();
  fireEvent.click(batchSummary);
  expect(list.getByText("原批已移除任务").closest("li")).toHaveTextContent("任务已移除");
  expect(list.queryByRole("button", { name: "打开本批任务 原批已移除任务" })).not.toBeInTheDocument();
  const detailFilter = list.getByRole("combobox", { name: "本批任务状态" });
  fireEvent.change(filter, { target: { value: "ready" } });
  fireEvent.change(search, { target: { value: "任务B" } });
  fireEvent.click(list.getByRole("button", { name: "打开本批任务 任务C" }));
  expect(screen.getByRole("heading", { name: "任务C", level: 3 })).toHaveFocus();
  expect(screen.getByRole("button", { name: "恢复任务" })).toBeVisible();
  expect(list.getByRole("button", { name: "未归档 2" })).toHaveAttribute("aria-pressed", "true");

  fireEvent.click(batchSummary);
  expect(batchDetails).not.toHaveAttribute("open");
  fireEvent.click(screen.getByRole("button", returnButton));
  expect(batchDetails).toHaveAttribute("open");
  expect(list.getByRole("button", { name: "打开本批任务 任务C" })).toHaveFocus();
  expect(list.getByRole("button", { name: "打开本批任务 任务C" })).toHaveAttribute("aria-current", "true");
  expect(list.getByRole("button", { name: "未归档 2" })).toHaveAttribute("aria-pressed", "true");
  expect(filter).toHaveValue("ready");
  expect(search).toHaveValue("任务B");
  expect(detailFilter).toHaveValue("all");

  fireEvent.change(detailFilter, { target: { value: "saved" } });
  fireEvent.click(list.getByRole("button", { name: "已归档 1" }));
  fireEvent.click(list.getByRole("button", { name: "打开本批任务 任务A" }));
  expect(screen.getByRole("heading", { name: "任务A", level: 3 })).toHaveFocus();
  expect(list.getByRole("button", { name: "打开本批任务 任务A" })).toHaveAttribute("aria-current", "true");
  expect(list.getByRole("button", { name: "已归档 1" })).toHaveAttribute("aria-pressed", "true");
  expect(filter).toHaveValue("ready");
  expect(search).toHaveValue("任务B");
  expect(detailFilter).toHaveValue("saved");
  fireEvent.change(detailFilter, { target: { value: "skipped" } });
  expect(list.queryByRole("button", { name: "打开本批任务 任务A" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", returnButton));
  expect(batchSummary).toHaveFocus();
  expect(detailFilter).toHaveValue("skipped");
  expect(screen.getByRole("heading", { name: "任务A", level: 3 })).toBeVisible();
  fireEvent.change(detailFilter, { target: { value: "saved" } });
  expect(batchPreview).toBeEnabled();
  expect(list.queryByRole("button", { name: /^继续本批未开始项/ })).not.toBeInTheDocument();
  fireEvent.click(list.getByRole("button", { name: "下载本批任务明细" }));
  const [report] = jest.mocked(downloadReviewFile).mock.calls[0];
  expect(report).toContain("- 任务A · 任务编号 A · 已保存");
  expect(report).toContain("- 任务B · 任务编号 B · 未开始");
  fireEvent.click(batchPreview);
  const preview = within(screen.getByRole("dialog", { name: "交付简报预览" }));
  expect(preview.getByRole("region", { name: "交付简报 Markdown" })).toHaveTextContent(summary.text);
  fireEvent.click(preview.getByRole("button", { name: "关闭预览" }));

  fireEvent.click(list.getByRole("button", { name: "前往待生成摘要" }));
  expect(filter).toHaveValue("summary-missing");
  expect(search).toHaveValue("任务B");
  expect(list.getByRole("button", { name: "未归档 2" })).toHaveAttribute("aria-pressed", "true");
  expect(detailFilter).toHaveValue("saved");
  expect(list.getByRole("button", { name: "继续本批未开始项（1）" })).toBeEnabled();

  fireEvent.change(detailFilter, { target: { value: "queued" } });
  const openSecondFromBatch = list.getByRole("button", { name: "打开本批任务 任务B" });
  fireEvent.click(openSecondFromBatch);
  expect(screen.getByRole("button", returnButton)).toBeVisible();
  fireEvent.click(list.getByRole("button", { name: "打开任务 任务B" }));
  expect(screen.queryByRole("button", returnButton)).not.toBeInTheDocument();
  fireEvent.click(openSecondFromBatch);
  expect(screen.getByRole("button", returnButton)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "新建需求" }));
  expect(screen.queryByRole("button", returnButton)).not.toBeInTheDocument();
  expect(generateAcceptanceSummary).toHaveBeenCalledTimes(beforeModelCalls);

  fireEvent.click(openSecondFromBatch);
  expect(screen.getByRole("button", returnButton)).toBeVisible();
  jest.mocked(getAgentRelayConnection).mockReturnValueOnce({
    baseUrl: "https://relay.example", protocol: "responses", apiKey: "test-key", model: "test-summary",
  });
  jest.mocked(generateAcceptanceSummary).mockResolvedValueOnce("任务B 新批摘要");
  fireEvent.click(list.getByRole("checkbox", { name: "选择生成验收摘要 任务B" }));
  fireEvent.click(list.getByRole("button", { name: "批量生成验收交付摘要" }));
  expect(await list.findByText(/已处理 1\/1 项/)).toBeVisible();
  expect(screen.getByRole("heading", { name: "任务B", level: 3 })).toBeVisible();
  expect(screen.queryByRole("button", returnButton)).not.toBeInTheDocument();
  expect(generateAcceptanceSummary).toHaveBeenCalledTimes(beforeModelCalls + 1);
});

test("keeps evidence links with their own acceptance attempts and displays them after archiving", () => {
  const run = task("A");
  run.approvedAt = "2026-11-27T07:00:00.000Z";
  run.versions[0].draft.questions = [];
  run.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "刷新后次数变化" }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: run.id, runs: [run] }));
  render(<RequirementReviewPage />);

  const checklist = within(screen.getByRole("region", { name: "验收清单" }));
  const previousEvidence = "https://example.test/initial.png";
  const newEvidence = "https://example.test/retest.png";
  const setEvidence = (value: string) => {
    fireEvent.change(checklist.getByLabelText("证据链接 R1"), { target: { value } });
  };
  const saveResult = checklist.getByRole("button", { name: "保存 R1 验收记录" });
  expect(saveResult).toBeDisabled();
  setEvidence("example.test/incomplete");
  fireEvent.click(saveResult);
  expect(screen.getByRole("alert")).toHaveTextContent("证据链接须为完整的 HTTP 或 HTTPS 地址");
  expect(checklist.queryByRole("link")).not.toBeInTheDocument();
  setEvidence(previousEvidence);
  expect(saveResult).toBeEnabled();
  fireEvent.click(saveResult);
  expect(checklist.getByRole("link", { name: previousEvidence })).toHaveAttribute("href", previousEvidence);

  fireEvent.change(checklist.getByLabelText("验收备注 R1"), { target: { value: "暂未保存的备注" } });
  fireEvent.click(checklist.getByRole("button", { name: "标记 R1 待复测" }));
  expect(checklist.getByLabelText("证据链接 R1")).toHaveValue("");
  expect(checklist.getByLabelText("验收备注 R1")).toHaveValue("暂未保存的备注");
  expect(checklist.getByRole("link", { name: previousEvidence })).toBeVisible();

  setEvidence("https://example.test/draft.png");
  fireEvent.click(checklist.getByRole("button", { name: "撤回 R1 复测交接" }));
  expect(checklist.getByLabelText("证据链接 R1")).toHaveValue(previousEvidence);
  fireEvent.click(checklist.getByRole("button", { name: "标记 R1 待复测" }));
  expect(checklist.getByLabelText("证据链接 R1")).toHaveValue("");
  fireEvent.change(checklist.getByLabelText("验收结果 R1"), { target: { value: "passed" } });
  setEvidence(newEvidence);
  fireEvent.click(checklist.getByRole("button", { name: "保存 R1 复测结果" }));

  expect(checklist.getByRole("link", { name: newEvidence })).toHaveAttribute("target", "_blank");
  const history = checklist.getByText("复测记录");
  fireEvent.click(history);
  const pastLink = within(history.closest("details")!).getByRole("link", { name: previousEvidence });
  expect(pastLink).toHaveAttribute("rel", "noopener noreferrer");
  fireEvent.click(screen.getByRole("button", { name: "归档任务" }));
  expect(checklist.queryByLabelText("证据链接 R1")).not.toBeInTheDocument();
  expect(checklist.getByRole("link", { name: newEvidence })).toBeVisible();
  expect(pastLink).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "恢复任务" }));
  fireEvent.change(checklist.getByLabelText("验收结果 R1"), { target: { value: "pending" } });
  expect(checklist.queryByLabelText("证据链接 R1")).not.toBeInTheDocument();
  fireEvent.click(checklist.getByRole("button", { name: "保存 R1 验收记录" }));
  const stored = JSON.parse(localStorage.getItem(workspaceKey)!) as { runs: RequirementReview[] };
  expect(stored.runs[0].acceptanceResults?.[0]).toHaveProperty("status", "pending");
  expect(stored.runs[0].acceptanceResults?.[0]).not.toHaveProperty("evidenceUrl");
});

test("can export the problem list from an archived task", () => {
  const run = task("A");
  run.approvedAt = "2026-11-27T07:00:00.000Z";
  run.archived = true;
  run.versions[0].draft.questions = [];
  run.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "首次超限时仍可打卡" }];
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: run.id, runs: [run] }));
  render(<RequirementReviewPage />);

  const checklist = within(screen.getByRole("region", { name: "验收清单" }));
  expect(checklist.queryByLabelText("验收结果 R1")).not.toBeInTheDocument();
  const exportIssues = checklist.getByRole("button", { name: "导出问题清单" });
  expect(exportIssues).toBeEnabled();
  fireEvent.click(exportIssues);
  expect(downloadReviewFile).toHaveBeenCalledWith(
    expect.stringContaining("首次超限时仍可打卡"), expect.stringMatching(/\.md$/), expect.stringContaining("text/markdown"),
  );
});

test("compares the selected draft to an earlier version and clears comparison when switching tasks", () => {
  const first = task("A");
  const v1 = first.versions[0];
  const v2 = { ...v1, draft: { ...v1.draft, summary: "每日阅读上限待确认" } };
  const v3 = {
    ...v2,
    draft: {
      ...v2.draft,
      summary: "每日最多阅读7次",
      requirements: [{ ...v1.draft.requirements[0], rule: "上限为7次" }],
      questions: [{ ...v1.draft.questions[0], answer: "7次", status: "applied" as const }],
    },
  };
  first.versions = [v1, v2, v3];
  const second = task("B");
  second.versions.push(second.versions[0]);
  localStorage.setItem(workspaceKey, JSON.stringify({ activeRunId: "A", runs: [first, second] }));
  render(<RequirementReviewPage />);

  fireEvent.click(screen.getByRole("button", { name: "对比版本" }));
  const comparison = screen.getByRole("region", { name: "版本差异" });
  expect(within(comparison).getByText("v2 → v3")).toBeVisible();
  expect(within(comparison).getByText("上限为7次")).toBeVisible();
  expect(within(comparison).getByText("7次")).toBeVisible();
  fireEvent.change(screen.getByLabelText("对比基准"), { target: { value: "0" } });
  expect(within(comparison).getByText("v1 → v3")).toBeVisible();
  expect(within(comparison).queryByText(v2.draft.summary)).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "打开任务 任务B" }));
  expect(screen.queryByRole("region", { name: "版本差异" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "对比版本" }));
  expect(screen.getByText("两个版本的用户目标、需求条目和澄清问题相同。")).toBeVisible();
  fireEvent.change(screen.getByLabelText("草稿版本"), { target: { value: "0" } });
  expect(screen.queryByRole("button", { name: "对比版本" })).not.toBeInTheDocument();
});
