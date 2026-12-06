import { DEFAULT_REVIEW_MODELS, type RequirementReview, type ReviewAcceptanceResult, type ReviewRetestDraft, type ReviewVersion } from "../../types";
import {
  completeWorkspaceAcceptances,
  deserializeReviewWorkspace,
  filterReviewRetestQueue,
  getReviewAcceptanceCompletionTarget,
  getReviewAcceptanceQueues,
  getReviewAcceptanceQueueTarget,
  getReviewTaskSummary,
  handoffReviewRepairs,
  isCurrentReviewAcceptanceCompletionTarget,
  isCurrentReviewAcceptanceQueueTarget,
  migrateLegacyReview,
  saveWorkspaceRetestAdvice,
  saveWorkspaceRetestDrafts,
} from "../review-workspace";

function version(): ReviewVersion {
  return {
    analyst: DEFAULT_REVIEW_MODELS.analyst,
    addressedIssues: [],
    draft: {
      summary: "阅读打卡", requirements: [{ id: "R1", title: "每日上限", rule: "每天5次", acceptance: "达到5次禁用按钮" }],
      questions: [{ id: "Q1", question: "每日上限？", blocking: true, answer: "5次", status: "applied" }],
    },
    review: { reviewer: DEFAULT_REVIEW_MODELS.reviewer, issues: [] },
  };
}

function run(id = "task-a"): RequirementReview {
  return { id, title: "阅读计数器 " + id, brief: "阅读打卡", versions: [version()] };
}

function runWithFailure(
  id: string,
  times: Pick<ReviewAcceptanceResult, "recordedAt" | "retestRequestedAt"> = {},
): RequirementReview {
  return {
    ...run(id),
    approvedAt: "2026-11-19T00:00:00.000Z",
    acceptanceResults: [{ requirementId: "R1", status: "failed", note: "按钮仍可点击", ...times }],
  };
}

function runWithDraft(id: string, draft: ReviewRetestDraft): RequirementReview {
  const task = runWithFailure(id, { retestRequestedAt: "2026-11-20T01:00:00.000Z" });
  task.acceptanceResults![0].retestDraft = draft;
  return task;
}

function runWithPassedAcceptance(id: string): RequirementReview {
  return {
    ...run(id),
    approvedAt: "2026-11-19T00:00:00.000Z",
    acceptanceResults: [{
      requirementId: "R1", status: "passed", note: "第六次打卡被拦截",
      recordedAt: "2026-11-20T00:00:00.000Z", evidenceUrl: "https://reports.example/passed",
      history: [{ status: "failed", note: "前次失败" }],
    }],
  };
}

test.each([null, "null"])("missing legacy task migrates to an empty workspace: %s", (serialized) => {
  expect(migrateLegacyReview(serialized)).toEqual({ activeRunId: null, runs: [] });
});

test("legacy tasks retain all versions, answers, review results and valid approval", () => {
  const stored = run();
  stored.versions = [version(), version()];
  stored.versions[0].draft.questions[0].status = "answered";
  stored.versions[1].addressedIssues = [{
    id: "I1", requirementId: "R1", severity: "blocking", problem: "缺少上限", suggestion: "明确次数",
  }];
  stored.approvedAt = "2026-11-19T00:00:00.000Z";
  expect(migrateLegacyReview(JSON.stringify(stored))).toEqual({ activeRunId: stored.id, runs: [stored] });
});

test("legacy text questions migrate and unsafe approval is revoked without removing task history", () => {
  const current = run();
  const legacyVersion = { ...version(), draft: { ...version().draft, questions: ["每日上限？"] } };
  const workspace = migrateLegacyReview(JSON.stringify({
    ...current, versions: [legacyVersion, legacyVersion], approvedAt: "2026-11-18",
  }));

  expect(workspace.activeRunId).toBe(current.id);
  expect(workspace.runs[0].versions).toHaveLength(2);
  expect(workspace.runs[0].versions[0].draft.questions[0]).toEqual({
    id: "Q1", question: "每日上限？", blocking: true, answer: "", status: "pending",
  });
  expect(workspace.runs[0].versions[1].draft.questions[0].id).toBe("Q1");
  expect(workspace.runs[0].approvedAt).toBeUndefined();
});

test("workspace refresh restores the selected task and every task's full content", () => {
  const first = run();
  const second = run("task-b");
  second.versions[0].draft.questions[0] = { ...second.versions[0].draft.questions[0], answer: "8次", status: "answered" };
  const stored = { activeRunId: second.id, runs: [first, second] };
  expect(deserializeReviewWorkspace(JSON.stringify(stored))).toEqual(stored);
});

test("workspace refresh preserves the new-task screen rather than selecting an old task", () => {
  const stored = { activeRunId: null, runs: [run()] };
  expect(deserializeReviewWorkspace(JSON.stringify(stored))).toEqual(stored);
});

test("an invalid selected task falls back to an existing task or the empty screen", () => {
  const first = run();
  expect(deserializeReviewWorkspace(JSON.stringify({ activeRunId: "missing", runs: [first] })))
    .toEqual({ activeRunId: first.id, runs: [first] });
  expect(deserializeReviewWorkspace(JSON.stringify({ activeRunId: "missing", runs: [] })))
    .toEqual({ activeRunId: null, runs: [] });
});

test("workspace loading also migrates old question formats inside each stored task", () => {
  const first = run();
  const legacy = { ...first, versions: [{ ...version(), draft: { ...version().draft, questions: ["每日上限？"] } }] };
  const workspace = deserializeReviewWorkspace(JSON.stringify({ activeRunId: first.id, runs: [legacy] }));
  expect(workspace.runs[0].versions[0].draft.questions[0]).toMatchObject({ id: "Q1", status: "pending", blocking: true });
});

test("task summaries derive progress from the latest task state and retain task identity", () => {
  const current = run();
  expect(getReviewTaskSummary(current)).toEqual({ id: current.id, title: current.title, versionCount: 1, status: "待确认" });
  current.versions[0].draft.questions.push({ id: "Q2", question: "需要美化吗？", blocking: false, answer: "", status: "pending" });
  expect(getReviewTaskSummary(current).status).toBe("待确认");
  current.versions[0].review!.issues.push({ id: "I1", requirementId: "R1", severity: "blocking", problem: "规则不完整", suggestion: "补齐" });
  expect(getReviewTaskSummary(current).status).toBe("待返修");
  delete current.versions[0].review;
  expect(getReviewTaskSummary(current).status).toBe("待评审");
  current.versions[0].draft.questions[0].status = "answered";
  expect(getReviewTaskSummary(current).status).toBe("待应用答复");
  current.versions[0].draft.questions.push({ id: "Q3", question: "谁能使用？", blocking: true, answer: "", status: "pending" });
  expect(getReviewTaskSummary(current).status).toBe("待澄清");
  current.versions = [];
  expect(getReviewTaskSummary(current)).toMatchObject({ versionCount: 0, status: "待分析" });
  current.approvedAt = "2026-11-19";
  expect(getReviewTaskSummary(current)).toEqual({
    id: current.id, title: current.title, versionCount: 0, status: "已确认",
  });
});

test("acceptance stages prioritize the latest failed result and require all results to pass before completion", () => {
  const current = run();
  current.approvedAt = "2026-11-19T00:00:00.000Z";
  current.versions[0].draft.requirements.push({
    id: "R2", title: "查看记录", rule: "展示今日记录", acceptance: "列表显示已保存的记录",
  });
  expect(getReviewTaskSummary(current)).toMatchObject({ status: "待验收", acceptanceStage: "pending" });

  current.acceptanceResults = [
    { requirementId: "R1", status: "failed", note: "按钮仍可点击" },
    { requirementId: "R2", status: "failed", note: "列表未刷新", retestRequestedAt: "2026-11-19T01:00:00.000Z" },
  ];
  expect(getReviewTaskSummary(current)).toMatchObject({ status: "待修复", acceptanceStage: "repair" });
  current.acceptanceResults[0].retestRequestedAt = "2026-11-19T02:00:00.000Z";
  expect(getReviewTaskSummary(current)).toMatchObject({ status: "待复测", acceptanceStage: "retest" });

  current.acceptanceResults = [{
    requirementId: "R1", status: "passed", note: "",
    history: [{ status: "failed", note: "按钮仍可点击" }],
  }];
  expect(getReviewTaskSummary(current)).toMatchObject({ status: "待验收", acceptanceStage: "pending" });

  current.acceptanceResults.push({ requirementId: "R2", status: "passed", note: "" });
  expect(getReviewTaskSummary(current)).toMatchObject({ status: "待确认验收", acceptanceStage: "ready" });
  current.acceptanceCompletedAt = "invalid";
  expect(getReviewTaskSummary(current)).toMatchObject({ status: "待确认验收", acceptanceStage: "ready" });
  current.acceptanceCompletedAt = "2026-11-20T00:00:00.000Z";
  expect(getReviewTaskSummary(current)).toMatchObject({ status: "验收完成", acceptanceStage: "completed" });
});

test("restored tasks derive acceptance stages without stored summary metadata", () => {
  const completed = run();
  completed.approvedAt = "2026-11-19T00:00:00.000Z";
  completed.acceptanceCompletedAt = "2026-11-20T00:00:00.000Z";
  completed.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "" }];
  completed.archived = true;
  const legacy = { ...run("task-b"), approvedAt: completed.approvedAt };
  const workspace = deserializeReviewWorkspace(JSON.stringify({
    activeRunId: legacy.id, runs: [completed, legacy],
  }));

  expect(workspace.activeRunId).toBe(legacy.id);
  expect(workspace.runs.map(getReviewTaskSummary)).toEqual([
    { id: completed.id, title: completed.title, versionCount: 1, status: "验收完成", acceptanceStage: "completed" },
    { id: legacy.id, title: legacy.title, versionCount: 1, status: "待验收", acceptanceStage: "pending" },
  ]);
});

test("acceptance results on an unapproved or invalid latest version do not create an acceptance stage", () => {
  const current = run();
  current.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "按钮仍可点击" }];
  expect(getReviewTaskSummary(current)).toEqual({
    id: current.id, title: current.title, versionCount: 1, status: "待确认",
  });

  current.approvedAt = "2026-11-19T00:00:00.000Z";
  current.acceptanceCompletedAt = "2026-11-20T00:00:00.000Z";
  current.versions.push({ ...version(), review: undefined });
  expect(getReviewTaskSummary(current)).toEqual({
    id: current.id, title: current.title, versionCount: 2, status: "已确认",
  });
});

test("queues distinguish matching requirement IDs and classify each failed item in a mixed-stage task", () => {
  const later = runWithFailure("task-a", { retestRequestedAt: "2026-11-20T02:00:00.000Z" });
  const earlier = runWithFailure("task-b", { retestRequestedAt: "2026-11-20T09:00:00.000+09:00" });
  earlier.versions[0].draft.requirements[0].title = "上限重置";
  later.versions[0].draft.requirements.push({
    id: "R2", title: "查看记录", rule: "展示今日记录", acceptance: "列表显示已保存的记录",
  });
  later.acceptanceResults!.push({ requirementId: "R2", status: "failed", note: "列表未刷新" });
  expect(getReviewTaskSummary(later).acceptanceStage).toBe("repair");

  expect(getReviewAcceptanceQueues([later, earlier])).toEqual({
    repairQueue: [{ taskId: later.id, taskTitle: later.title, requirementId: "R2", requirementTitle: "查看记录" }],
    retestQueue: [
      {
        taskId: earlier.id, taskTitle: earlier.title, requirementId: "R1", requirementTitle: "上限重置",
        queuedAt: "2026-11-20T09:00:00.000+09:00",
      },
      {
        taskId: later.id, taskTitle: later.title, requirementId: "R1", requirementTitle: "每日上限",
        queuedAt: "2026-11-20T02:00:00.000Z",
      },
    ],
  });
});

test("repair queue sorts dated failures oldest first and keeps undated failures last in workspace order", () => {
  const undated = runWithFailure("legacy");
  const later = runWithFailure("later", { recordedAt: "2026-11-20T02:00:00.000Z" });
  const invalidDate = runWithFailure("invalid-date", { recordedAt: "invalid" });
  const earlier = runWithFailure("earlier", { recordedAt: "2026-11-20T09:00:00.000+09:00" });
  const tied = runWithFailure("tied", { recordedAt: "2026-11-20T00:00:00.000Z" });

  const { repairQueue, retestQueue } = getReviewAcceptanceQueues([undated, later, invalidDate, earlier, tied]);
  expect(repairQueue.map(({ taskId }) => taskId)).toEqual([
    earlier.id, tied.id, later.id, undated.id, invalidDate.id,
  ]);
  expect(repairQueue.map(({ queuedAt }) => queuedAt)).toEqual([
    "2026-11-20T09:00:00.000+09:00", "2026-11-20T00:00:00.000Z", "2026-11-20T02:00:00.000Z", undefined, undefined,
  ]);
  expect(retestQueue).toEqual([]);
});

test("queues exclude archived, completed and invalid tasks and ignore historical results", () => {
  const current = runWithFailure("task-a", { retestRequestedAt: "2026-11-20T01:00:00.000Z" });
  const prior = current.acceptanceResults![0];
  const passed = { ...current, acceptanceResults: [{
    ...prior, status: "passed" as const, retestRequestedAt: undefined, history: [prior],
  }] };
  const failedAgain = { ...current, acceptanceResults: [{ ...prior, retestRequestedAt: undefined, history: [prior] }] };
  const pending = { ...current, acceptanceResults: [{ ...prior, status: "pending" as const }] };
  const unknown = { ...current, acceptanceResults: [{ ...prior, requirementId: "R99" }] };
  const invalidTime = { ...current, acceptanceResults: [{ ...prior, retestRequestedAt: "invalid" }] };
  const omitted = [
    { ...current, archived: true },
    { ...current, acceptanceCompletedAt: "2026-11-21T00:00:00.000Z" },
    { ...failedAgain, archived: true },
    { ...current, approvedAt: undefined },
    { ...current, versions: [{ ...version(), review: undefined }] },
    passed, pending, unknown, invalidTime,
  ];

  expect(getReviewAcceptanceQueues(omitted)).toEqual({ repairQueue: [], retestQueue: [] });
  expect(getReviewAcceptanceQueues([...omitted, failedAgain])).toEqual({
    repairQueue: [{ taskId: current.id, taskTitle: current.title, requirementId: "R1", requirementTitle: "每日上限" }],
    retestQueue: [],
  });
});

test("batch handoff updates selected failures across tasks and retains the original acceptance data", () => {
  const first = runWithFailure("task-a", { recordedAt: "2026-11-20T01:00:00.000Z" });
  const second = runWithFailure("task-b");
  const untouched = runWithFailure("task-c");
  const prior = {
    ...first.acceptanceResults![0], repairNote: "修复日上限按钮", evidenceUrl: "https://reports.example/failure",
    history: [{ status: "failed" as const, note: "上次复测仍可点击" }],
  };
  first.versions[0].draft.requirements.push({ id: "R2", title: "查看记录", rule: "展示记录", acceptance: "记录可以查看" });
  first.acceptanceResults = [prior, { requirementId: "R2", status: "failed", note: "列表未显示" }];

  const workspace = { runs: [first, second, untouched], activeRunId: untouched.id };
  const targets = [getReviewAcceptanceQueueTarget(first, "R1", "repair")!, getReviewAcceptanceQueueTarget(first, "R2", "repair")!,
    getReviewAcceptanceQueueTarget(second, "R1", "repair")!];

  const updated = handoffReviewRepairs(workspace, targets);
  expect(updated.activeRunId).toBe(workspace.activeRunId);
  expect(updated.runs[0].acceptanceResults).toEqual([
    { ...prior, retestRequestedAt: expect.any(String) },
    { ...first.acceptanceResults[1], retestRequestedAt: expect.any(String) },
  ]);
  expect(updated.runs[1].acceptanceResults).toEqual([
    { ...second.acceptanceResults![0], retestRequestedAt: expect.any(String) },
  ]);
  expect(updated.runs[2]).toBe(untouched);
  expect(first.acceptanceResults[0]).toBe(prior);
  expect(prior).not.toHaveProperty("retestRequestedAt");
});

test("batch handoff leaves earlier targets unchanged when a later selection is stale or duplicated", () => {
  const first = runWithFailure("task-a");
  const second = runWithFailure("task-b");
  const initial = { runs: [first, second], activeRunId: first.id };
  const firstTarget = getReviewAcceptanceQueueTarget(first, "R1", "repair")!;
  const secondTarget = getReviewAcceptanceQueueTarget(second, "R1", "repair")!;
  const entry = second.acceptanceResults![0];
  const updatedSecondTasks: RequirementReview[] = [
    { ...second, archived: true },
    { ...second, acceptanceCompletedAt: "2026-11-20T01:00:00.000Z" },
    { ...second, approvedAt: undefined },
    { ...second, approvedAt: "2026-11-20T01:00:00.000Z" },
    { ...second, versions: [version(), version()] },
    { ...second, acceptanceResults: [{ ...entry, status: "passed" }] },
    { ...second, acceptanceResults: [{ ...entry, retestRequestedAt: "2026-11-20T01:00:00.000Z" }] },
    { ...second, acceptanceResults: [{ ...entry, repairNote: "新修复说明" }] },
    { ...second, acceptanceResults: [{ ...entry, evidenceUrl: "https://reports.example/new-failure" }] },
  ];

  expect(isCurrentReviewAcceptanceQueueTarget(second, secondTarget)).toBe(true);
  for (const updatedSecond of updatedSecondTasks) {
    const workspace = { ...initial, runs: [first, updatedSecond] };
    expect(isCurrentReviewAcceptanceQueueTarget(updatedSecond, secondTarget)).toBe(false);
    expect(handoffReviewRepairs(workspace, [firstTarget, secondTarget])).toBe(workspace);
  }
  expect(handoffReviewRepairs(initial, [firstTarget, firstTarget])).toBe(initial);
  expect(handoffReviewRepairs(initial, [])).toBe(initial);
  const missingTask = { ...initial, runs: [first] };
  expect(handoffReviewRepairs(missingTask, [firstTarget, secondTarget])).toBe(missingTask);
});

test("saving a queue suggestion updates only its task and initializes that row's step progress", () => {
  const retestRequestedAt = "2026-11-20T01:00:00.000Z";
  const selected = runWithFailure("task-a", { retestRequestedAt });
  const active = runWithFailure("task-b", { retestRequestedAt });
  const workspace = { activeRunId: active.id, runs: [selected, active] };
  const suggestion = { model: DEFAULT_REVIEW_MODELS.reviewer, steps: ["尝试第六次打卡"], expected: "无法再次打卡" };
  const target = getReviewAcceptanceQueueTarget(selected, "R1", "retest")!;
  expect(target.failure).toMatchObject({ title: "每日上限", criterion: "达到5次禁用按钮" });
  expect(handoffReviewRepairs(workspace, [target])).toBe(workspace);

  const updated = saveWorkspaceRetestAdvice(workspace, target, suggestion);
  expect(updated.activeRunId).toBe(active.id);
  expect(updated.runs[1]).toBe(active);
  expect(updated.runs[0].acceptanceResults?.[0]).toEqual({ ...selected.acceptanceResults![0], retestAdvice: suggestion });
  expect(selected.acceptanceResults?.[0]).not.toHaveProperty("retestAdvice");
  const { retestQueue } = getReviewAcceptanceQueues(updated.runs);
  expect(retestQueue).toHaveLength(2);
  expect(retestQueue[0].retestProgress).toEqual({ completed: 0, total: 1 });
  expect(retestQueue[1]).not.toHaveProperty("retestProgress");
  expect(getReviewAcceptanceQueueTarget(updated.runs[0], "R1", "retest")).toBeUndefined();
  expect(saveWorkspaceRetestAdvice(updated, target, { ...suggestion, expected: "过期结果" })).toBe(updated);
});

test("retest filters use current step progress and preserve queue order", () => {
  const awaitingAdvice = runWithFailure("no-advice", { retestRequestedAt: "2026-11-20T01:00:00.000Z" });
  const unstarted = runWithFailure("legacy", { retestRequestedAt: "2026-11-20T02:00:00.000Z" });
  const inProgress = runWithFailure("partial", { retestRequestedAt: "2026-11-20T03:00:00.000Z" });
  const finished = runWithFailure("finished", { retestRequestedAt: "2026-11-20T04:00:00.000Z" });
  const repair = runWithFailure("repair");
  const advice = {
    model: DEFAULT_REVIEW_MODELS.reviewer, steps: ["记录已有次数", "尝试第六次打卡"], expected: "不能重复打卡",
  };
  awaitingAdvice.acceptanceResults![0].history = [{
    status: "failed", note: "已有过复测", retestAdvice: advice, retestCompletedSteps: [0, 1],
  }];
  for (const task of [unstarted, inProgress, finished]) {
    task.acceptanceResults![0].retestAdvice = advice;
  }
  inProgress.acceptanceResults![0].retestCompletedSteps = [1, 1, -1, 2];
  finished.acceptanceResults![0].retestCompletedSteps = [1, 0];

  const { retestQueue, repairQueue } = getReviewAcceptanceQueues([finished, inProgress, awaitingAdvice, unstarted, repair]);
  expect(retestQueue.map(({ taskId, retestProgress }) => [taskId, retestProgress])).toEqual([
    [awaitingAdvice.id, undefined],
    [unstarted.id, { completed: 0, total: 2 }],
    [inProgress.id, { completed: 1, total: 2 }],
    [finished.id, { completed: 2, total: 2 }],
  ]);
  expect(repairQueue[0]).not.toHaveProperty("retestProgress");
  expect(filterReviewRetestQueue(retestQueue, "all")).toBe(retestQueue);
  expect(filterReviewRetestQueue(retestQueue, "needs-advice")).toEqual([retestQueue[0]]);
  expect(filterReviewRetestQueue(retestQueue, "incomplete")).toEqual([retestQueue[1], retestQueue[2]]);
  expect(filterReviewRetestQueue(retestQueue, "complete")).toEqual([retestQueue[3]]);
  expect(filterReviewRetestQueue([{ ...retestQueue[3], retestProgress: { completed: 0, total: 0 } }], "complete")).toEqual([]);
});

test("a queued suggestion is rejected when the handoff or the confirmed model input changes", () => {
  const selected = runWithFailure("task-a", { retestRequestedAt: "2026-11-20T01:00:00.000Z" });
  const target = getReviewAcceptanceQueueTarget(selected, "R1", "retest")!;
  const entry = selected.acceptanceResults![0];
  const suggestion = { model: DEFAULT_REVIEW_MODELS.reviewer, steps: ["尝试第六次打卡"], expected: "无法再次打卡" };
  const renamed = version();
  renamed.draft.requirements[0].title = "单日上限";
  const changedCriterion = version();
  changedCriterion.draft.requirements[0].acceptance = "达到5次弹出提示";
  const changedTasks: RequirementReview[] = [
    { ...selected, archived: true },
    { ...selected, acceptanceCompletedAt: "2026-11-21T00:00:00.000Z" },
    { ...selected, approvedAt: undefined },
    { ...selected, approvedAt: "2026-11-20T00:00:00.000Z" },
    { ...selected, versions: [version(), version()] },
    { ...selected, versions: [renamed] },
    { ...selected, versions: [changedCriterion] },
    { ...selected, acceptanceResults: [{ ...entry, retestRequestedAt: undefined }] },
    { ...selected, acceptanceResults: [{ ...entry, retestRequestedAt: "invalid" }] },
    { ...selected, acceptanceResults: [{ ...entry, repairNote: "新的修复说明" }] },
  ];

  for (const changed of changedTasks) {
    const workspace = { activeRunId: changed.id, runs: [changed] };
    expect(isCurrentReviewAcceptanceQueueTarget(changed, target)).toBe(false);
    expect(saveWorkspaceRetestAdvice(workspace, target, suggestion)).toBe(workspace);
  }
});

test("the saved-drafts view includes any draft status only for current retest items", () => {
  const pending = runWithDraft("draft-pending", { status: "pending", note: "继续确认" });
  const passed = runWithDraft("draft-passed", { status: "passed", note: "已复测" });
  const noDraft = runWithFailure("no-draft", { retestRequestedAt: "2026-11-20T02:00:00.000Z" });
  const archived = { ...passed, id: "draft-archived", archived: true };
  const repair = { ...pending, id: "unhanded", acceptanceResults: [{ ...pending.acceptanceResults![0], retestRequestedAt: undefined }] };
  const { repairQueue, retestQueue } = getReviewAcceptanceQueues([pending, passed, noDraft, archived, repair]);

  expect(repairQueue[0]).not.toHaveProperty("retestDraftStatus");
  expect(retestQueue.map(({ taskId, retestDraftStatus }) => [taskId, retestDraftStatus])).toEqual([
    [pending.id, "pending"], [passed.id, "passed"], [noDraft.id, undefined],
  ]);
  expect(filterReviewRetestQueue(retestQueue, "drafts")).toEqual(retestQueue.slice(0, 2));
  expect(getReviewAcceptanceQueueTarget(archived, "R1", "retest-draft")).toBeUndefined();
  expect(getReviewAcceptanceQueueTarget(repair, "R1", "retest-draft")).toBeUndefined();
  expect(getReviewAcceptanceQueueTarget(noDraft, "R1", "retest-draft")).toBeUndefined();
});

test("submitting several drafts saves each draft outcome and writes the original result into history", () => {
  const first = runWithDraft("task-a", { status: "passed", note: "第六次被拒绝", evidenceUrl: "https://reports.example/retest" });
  const second = runWithDraft("task-b", { status: "failed", note: "仍能重复打卡" });
  const untouched = runWithDraft("task-c", { status: "passed", note: "另一项结果" });
  const original = first.acceptanceResults![0];
  const oldHistory = { status: "failed" as const, note: "前次失败" };
  original.recordedAt = "2026-11-20T00:00:00.000Z";
  original.evidenceUrl = "https://reports.example/initial";
  original.history = [oldHistory];
  original.retestAdvice = { model: DEFAULT_REVIEW_MODELS.reviewer, steps: ["重复打卡"], expected: "阻止打卡" };
  original.retestCompletedSteps = [0];
  first.versions[0].draft.requirements.push({ id: "R2", title: "查看记录", rule: "展示记录", acceptance: "记录可查" });
  first.acceptanceResults!.push({ ...original, requirementId: "R2", retestDraft: { status: "pending", note: "待复查" } });
  const workspace = { activeRunId: untouched.id, runs: [first, second, untouched] };
  const targets = [getReviewAcceptanceQueueTarget(first, "R1", "retest-draft")!,
    getReviewAcceptanceQueueTarget(second, "R1", "retest-draft")!, getReviewAcceptanceQueueTarget(first, "R2", "retest-draft")!];

  const updated = saveWorkspaceRetestDrafts(workspace, targets);
  expect(updated.activeRunId).toBe(workspace.activeRunId);
  expect(updated.runs[2]).toBe(untouched);
  const [passed, pending] = updated.runs[0].acceptanceResults!;
  expect(passed).toMatchObject({
    requirementId: "R1", status: "passed", note: "第六次被拒绝", evidenceUrl: "https://reports.example/retest",
    history: [oldHistory, {
      status: "failed", note: original.note, evidenceUrl: original.evidenceUrl,
      retestAdvice: original.retestAdvice, retestCompletedSteps: [0],
    }],
  });
  expect(passed.history?.[1]).not.toHaveProperty("retestDraft");
  expect(pending).toMatchObject({ requirementId: "R2", status: "pending", note: "待复查" });
  expect(pending).not.toHaveProperty("evidenceUrl");
  expect(updated.runs[1].acceptanceResults![0]).toMatchObject({ status: "failed", note: "仍能重复打卡" });
  for (const result of updated.runs.slice(0, 2).flatMap((task) => task.acceptanceResults!)) {
    expect(result).not.toHaveProperty("retestRequestedAt");
    expect(result).not.toHaveProperty("retestDraft");
  }
  expect(original.retestDraft?.status).toBe("passed");
  const { retestQueue, repairQueue } = getReviewAcceptanceQueues(updated.runs);
  expect(filterReviewRetestQueue(retestQueue, "drafts").map(({ taskId }) => taskId)).toEqual([untouched.id]);
  expect(repairQueue.map(({ taskId }) => taskId)).toEqual([second.id]);
});

test("a stale, missing, inactive, duplicate or incompatible draft target leaves the whole batch unchanged", () => {
  const first = runWithDraft("task-a", { status: "passed", note: "已复测" });
  const second = runWithDraft("task-b", { status: "failed", note: "仍可点击" });
  const workspace = { activeRunId: first.id, runs: [first, second] };
  const firstTarget = getReviewAcceptanceQueueTarget(first, "R1", "retest-draft")!;
  const secondTarget = getReviewAcceptanceQueueTarget(second, "R1", "retest-draft")!;
  const entry = second.acceptanceResults![0];
  const changedTasks: RequirementReview[] = [
    { ...second, archived: true },
    { ...second, approvedAt: undefined },
    { ...second, acceptanceCompletedAt: "2026-11-20T02:00:00.000Z" },
    { ...second, acceptanceResults: [{ ...entry, retestRequestedAt: undefined }] },
    { ...second, acceptanceResults: [{ ...entry, retestRequestedAt: "2026-11-20T02:00:00.000Z" }] },
    { ...second, acceptanceResults: [{ ...entry, retestDraft: undefined }] },
    { ...second, acceptanceResults: [{ ...entry, retestDraft: { status: "passed", note: "另一标签页的新草稿" } }] },
  ];
  for (const changed of changedTasks) {
    const latest = { ...workspace, runs: [first, changed] };
    expect(saveWorkspaceRetestDrafts(latest, [firstTarget, secondTarget])).toBe(latest);
  }
  const missing = { ...workspace, runs: [first] };
  expect(saveWorkspaceRetestDrafts(missing, [firstTarget, secondTarget])).toBe(missing);
  expect(saveWorkspaceRetestDrafts(workspace, [firstTarget, firstTarget])).toBe(workspace);
  expect(saveWorkspaceRetestDrafts(workspace, [firstTarget, { ...secondTarget, kind: "retest" }])).toBe(workspace);
  expect(saveWorkspaceRetestDrafts(workspace, [])).toBe(workspace);
});

test("batch completion selects only unarchived confirmed tasks whose current items all passed", () => {
  const passed = runWithPassedAcceptance("passed");
  const noItems = version();
  noItems.draft.requirements = [];
  const latestUnreviewed = { ...version(), review: undefined };
  for (const ineligible of [
    runWithFailure("failed"),
    { ...passed, archived: true },
    { ...passed, approvedAt: undefined },
    { ...passed, acceptanceCompletedAt: "2026-11-21T00:00:00.000Z" },
    { ...passed, acceptanceResults: [] },
    { ...passed, versions: [noItems] },
    { ...passed, versions: [version(), latestUnreviewed] },
  ]) expect(getReviewAcceptanceCompletionTarget(ineligible)).toBeUndefined();

  expect(getReviewAcceptanceCompletionTarget(passed)).toMatchObject({
    taskId: passed.id, approvedAt: passed.approvedAt, versionCount: 1,
    items: [{ requirementId: "R1", status: "passed", criterion: "达到5次禁用按钮" }],
  });
});

test("batch completion preserves the active task, unselected tasks and original acceptance data", () => {
  const first = runWithPassedAcceptance("task-a");
  const second = runWithPassedAcceptance("task-b");
  const unselected = runWithPassedAcceptance("task-c");
  const workspace = { activeRunId: unselected.id, runs: [first, second, unselected] };
  const targets = [getReviewAcceptanceCompletionTarget(first)!, getReviewAcceptanceCompletionTarget(second)!];

  const completed = completeWorkspaceAcceptances(workspace, targets);
  expect(completed.activeRunId).toBe(unselected.id);
  expect(completed.runs[2]).toBe(unselected);
  [first, second].forEach((task, index) => {
    const saved = completed.runs[index];
    expect(Number.isFinite(Date.parse(saved.acceptanceCompletedAt!))).toBe(true);
    expect(getReviewTaskSummary(saved).acceptanceStage).toBe("completed");
    expect(saved.acceptanceResults).toBe(task.acceptanceResults);
    expect(task.acceptanceCompletedAt).toBeUndefined();
  });
});

test("batch completion returns the original workspace if any selected acceptance snapshot changed", () => {
  const first = runWithPassedAcceptance("task-a");
  const second = runWithPassedAcceptance("task-b");
  const secondItem = { id: "R2", title: "查看记录", rule: "展示当前记录", acceptance: "当前记录可查看" };
  second.versions[0].draft.requirements.push(secondItem);
  second.acceptanceResults!.push({ requirementId: "R2", status: "passed", note: "已查看记录" });
  const workspace = { activeRunId: first.id, runs: [first, second] };
  const firstTarget = getReviewAcceptanceCompletionTarget(first)!;
  const secondTarget = getReviewAcceptanceCompletionTarget(second)!;
  const [passed, other] = second.acceptanceResults!;
  const changedCriterion = version();
  changedCriterion.draft.requirements[0].acceptance = "达到5次提示上限";
  changedCriterion.draft.requirements.push(secondItem);
  const reordered = version();
  reordered.draft.requirements.unshift(secondItem);
  const changedTasks: RequirementReview[] = [
    { ...second, archived: true },
    { ...second, approvedAt: undefined },
    { ...second, approvedAt: "2026-11-21T00:00:00.000Z" },
    { ...second, acceptanceCompletedAt: "2026-11-21T00:00:00.000Z" },
    { ...second, versions: [version(), second.versions[0]] },
    { ...second, versions: [changedCriterion] },
    { ...second, versions: [reordered] },
    { ...second, acceptanceResults: [{ ...passed, status: "failed" }, other] },
    { ...second, acceptanceResults: [{ ...passed, note: "另一标签页更新备注" }, other] },
    { ...second, acceptanceResults: [{ ...passed, evidenceUrl: "https://reports.example/updated" }, other] },
  ];
  for (const changed of changedTasks) {
    const latest = { ...workspace, runs: [first, changed] };
    expect(isCurrentReviewAcceptanceCompletionTarget(changed, secondTarget)).toBe(false);
    expect(completeWorkspaceAcceptances(latest, [firstTarget, secondTarget])).toBe(latest);
  }
  const missing = { ...workspace, runs: [first] };
  expect(completeWorkspaceAcceptances(missing, [firstTarget, secondTarget])).toBe(missing);
  expect(completeWorkspaceAcceptances(workspace, [firstTarget, firstTarget])).toBe(workspace);
  expect(completeWorkspaceAcceptances(workspace, [])).toBe(workspace);
});
