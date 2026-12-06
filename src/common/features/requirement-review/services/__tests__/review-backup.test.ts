import { DEFAULT_REVIEW_MODELS, type RequirementReview, type ReviewWorkspace } from "../../types";
import {
  mergeReviewBackup,
  parseReviewBackup,
  REVIEW_BACKUP_MAX_BYTES,
  serializeReviewBackup,
} from "../review-backup";

const issue = {
  id: "I1",
  requirementId: "R1",
  severity: "blocking" as const,
  problem: "上限未明确",
  suggestion: "补全规则",
};

const acceptancePlan = {
  model: { ...DEFAULT_REVIEW_MODELS.reviewer, viaRelay: true },
  cases: [{
    requirementId: "R1",
    scenario: "达到当日阅读次数上限",
    steps: ["完成七次阅读打卡", "尝试进行第八次打卡"],
    expected: "第八次打卡入口不可用",
  }],
};

function confirmedTask(): RequirementReview {
  const requirement = { id: "R1", title: "阅读上限", rule: "上限待定", acceptance: "达到上限后禁用" };
  const question = { id: "Q1", question: "每日最多几次？", blocking: true, answer: "7 次" };
  return {
    id: "reading",
    title: "阅读打卡",
    brief: "限制每日阅读打卡次数",
    versions: [{
      analyst: DEFAULT_REVIEW_MODELS.analyst,
      draft: {
        summary: "限制阅读打卡",
        requirements: [requirement],
        questions: [{ ...question, status: "answered" }],
      },
      addressedIssues: [],
      review: { reviewer: DEFAULT_REVIEW_MODELS.reviewer, issues: [issue] },
    }, {
      analyst: { ...DEFAULT_REVIEW_MODELS.analyst, viaRelay: true },
      draft: {
        summary: "每日最多 7 次",
        requirements: [{ ...requirement, rule: "每日 7 次" }],
        questions: [{ ...question, status: "applied" }],
      },
      addressedIssues: [issue],
      review: { reviewer: DEFAULT_REVIEW_MODELS.reviewer, issues: [] },
    }],
    approvedAt: "2026-11-22T08:00:00.000Z",
  };
}

function unstartedTask(): RequirementReview {
  return { id: "welcome", title: "欢迎页", brief: "设置欢迎标题", versions: [] };
}

function backupEnvelope(workspace: unknown, version: unknown = 1): string {
  return JSON.stringify({ format: "requirement-review-backup", version, workspace });
}

test("backup round trip preserves task history, decisions, issues, approval and archive state", () => {
  const workspace = { activeRunId: "reading", runs: [{ ...confirmedTask(), archived: true }, unstartedTask()] };
  expect(parseReviewBackup(serializeReviewBackup(workspace))).toEqual(workspace);
});

test("preserves explicit first-review modes and rejects unknown modes in version 1 backups", () => {
  const run = unstartedTask();
  const workspace: ReviewWorkspace = {
    activeRunId: run.id,
    runs: [{ ...run, initialReviewMode: "self-review" }, { ...confirmedTask(), initialReviewMode: "independent" }],
  };

  expect(parseReviewBackup(serializeReviewBackup(workspace))).toEqual(workspace);
  expect(() => parseReviewBackup(backupEnvelope({
    ...workspace,
    runs: [{ ...run, initialReviewMode: "automatic" }],
  }))).toThrow("首轮评审方式");
});

test("keeps cancellation status in a backup without linking it to the local server", () => {
  const run = unstartedTask();
  const workspace: ReviewWorkspace = {
    activeRunId: run.id,
    runs: [{ ...run, initialReviewCancelled: true, initialReviewJobId: "job-alpha" }],
  };

  expect(parseReviewBackup(serializeReviewBackup(workspace)).runs).toEqual([{ ...run, initialReviewCancelled: true }]);
  expect(() => parseReviewBackup(backupEnvelope({
    activeRunId: "reading",
    runs: [{ ...confirmedTask(), initialReviewCancelled: true }],
  }))).toThrow("首轮评审取消状态");
});

test("preserves saved acceptance results and keeps older backups readable", () => {
  const run = confirmedTask();
  const workspace = { activeRunId: run.id, runs: [run] };
  expect(parseReviewBackup(backupEnvelope(workspace)).runs[0].acceptanceResults).toBeUndefined();

  run.acceptanceResults = [{ requirementId: "R1", status: "failed", note: "第 8 次仍可点击。\n已记录复现步骤。" }];
  expect(parseReviewBackup(serializeReviewBackup(workspace))).toEqual(workspace);
});

test("round-trips evidence on passed and failed attempts in version 1 backups", () => {
  const run = confirmedTask();
  run.acceptanceResults = [{
    requirementId: "R1",
    status: "passed",
    note: "复测已通过。",
    evidenceUrl: "https://reports.example.test",
    history: [{
      status: "failed",
      note: "第八次仍可打卡。",
      evidenceUrl: "http://reports.example.test/runs/7#failure",
    }],
  }];
  const workspace = { activeRunId: run.id, runs: [run] };
  const backup = serializeReviewBackup(workspace);
  const exported = JSON.parse(backup);
  const record = exported.workspace.runs[0].acceptanceResults[0];

  expect(exported.version).toBe(1);
  expect(record.evidenceUrl).toBe("https://reports.example.test/");
  expect(record.history[0].evidenceUrl).toBe("http://reports.example.test/runs/7#failure");
  expect(parseReviewBackup(backup).runs[0].acceptanceResults).toEqual([record]);
});

test("drops unsafe evidence and pending links while keeping the rest of the backup", () => {
  const run = confirmedTask();
  const history = [
    { status: "failed", note: "旧备份没有链接。" },
    { status: "failed", note: "拒绝脚本链接。", evidenceUrl: "javascript:alert(1)" },
    { status: "passed", note: "拒绝凭证链接。", evidenceUrl: "https://name:password@reports.example.test/result" },
    { status: "failed", note: "拒绝相对路径。", evidenceUrl: "/result" },
    { status: "passed", note: "拒绝非字符串字段。", evidenceUrl: 4 },
    { status: "pending", note: "待验收时没有证据。", evidenceUrl: "https://reports.example.test/pending" },
  ];
  const backup = backupEnvelope({
    activeRunId: run.id,
    runs: [{
      ...run,
      acceptanceResults: [{
        requirementId: "R1",
        status: "failed",
        note: "保留当前验收备注。",
        evidenceUrl: "//reports.example.test/unqualified",
        history,
      }],
    }],
  });
  const [record] = parseReviewBackup(backup).runs[0].acceptanceResults ?? [];

  expect(record).toEqual({
    requirementId: "R1",
    status: "failed",
    note: "保留当前验收备注。",
    history: history.map(({ status, note }) => ({ status, note })),
  });
});

test("preserves acceptance timestamps and prior outcomes in backup round trips", () => {
  const run = confirmedTask();
  const record = {
    requirementId: "R1",
    status: "passed" as const,
    note: "已通过复验",
    recordedAt: "2026-11-25T08:00:00.000Z",
    history: [
      { status: "failed" as const, note: "第 8 次仍可点击" },
      { status: "pending" as const, note: "", recordedAt: "2026-11-24T08:00:00.000Z" },
    ],
  };
  run.acceptanceResults = [record];
  const workspace = { activeRunId: run.id, runs: [run] };

  expect(parseReviewBackup(serializeReviewBackup(workspace))).toEqual(workspace);
});

test("preserves repair notes for current and previous failed entries in version 1 backups", () => {
  const run = confirmedTask();
  const record = {
    requirementId: "R1",
    status: "failed" as const,
    note: "复测仍失败",
    repairNote: "补上边界校验。\n覆盖第八次打卡。",
    history: [
      { status: "failed" as const, note: "入口仍可点击", repairNote: "禁用打卡入口。" },
      { status: "pending" as const, note: "" },
    ],
  };
  run.acceptanceResults = [record];
  const workspace = { activeRunId: run.id, runs: [run] };
  const exported = serializeReviewBackup(workspace);

  expect(JSON.parse(exported).version).toBe(1);
  expect(parseReviewBackup(exported)).toEqual(workspace);
});

test("rejects blank or invalid repair notes and repair notes on non-failed entries", () => {
  const run = confirmedTask();
  const record = { requirementId: "R1", status: "failed", note: "" };
  const readWithRecord = (extensions: Record<string, unknown>) =>
    parseReviewBackup(backupEnvelope({
      activeRunId: run.id,
      runs: [{ ...run, acceptanceResults: [{ ...record, ...extensions }] }],
    }));

  expect(() => readWithRecord({ repairNote: " \r\n " })).toThrow("修复说明");
  expect(() => readWithRecord({ repairNote: 5 })).toThrow("修复说明");
  expect(() => readWithRecord({ status: "passed", repairNote: "调整校验" })).toThrow("修复说明");
  expect(() => readWithRecord({ history: [{ status: "pending", note: "", repairNote: "调整校验" }] }))
    .toThrow("修复说明");
});

test("preserves retest handoff times on current and historical failures in version 1 backups", () => {
  const run = confirmedTask();
  const currentFailure = {
    requirementId: "R1",
    status: "failed" as const,
    note: "复测仍失败",
    retestRequestedAt: "2026-11-25T08:00:00.000Z",
    history: [{
      status: "failed" as const,
      note: "按钮仍可点击",
      repairNote: "调整按钮逻辑",
      retestRequestedAt: "2026-11-24T08:00:00.000Z",
    }],
  };
  run.acceptanceResults = [currentFailure];
  const workspace = { activeRunId: run.id, runs: [run] };
  const exported = serializeReviewBackup(workspace);

  expect(JSON.parse(exported).version).toBe(1);
  expect(parseReviewBackup(exported)).toEqual(workspace);
});

test("round-trips a current retest draft while excluding history drafts and unrelated metadata", () => {
  const run = confirmedTask();
  const retestRequestedAt = "2026-11-25T08:00:00.000Z";
  const retestDraft = { status: "passed" as const, note: "  复测结果待确认  ", evidenceUrl: "https://reports.example.test" };
  run.acceptanceResults = [{
    requirementId: "R1", status: "failed", note: "原失败记录", retestRequestedAt,
    retestDraft: { ...retestDraft, ...{ unrelatedProperty: "不要导出" } },
    history: [{ status: "failed", note: "上次记录", retestRequestedAt, ...{ retestDraft } }],
  }];
  const backup = serializeReviewBackup({ activeRunId: run.id, runs: [run] });
  const envelope = JSON.parse(backup);
  const [record] = envelope.workspace.runs[0].acceptanceResults;

  expect(envelope.version).toBe(1);
  expect(record.retestDraft).toEqual({ status: "passed", note: "复测结果待确认", evidenceUrl: "https://reports.example.test/" });
  expect(record.history[0]).not.toHaveProperty("retestDraft");
  expect(parseReviewBackup(backup).runs[0].acceptanceResults).toEqual([record]);
});

test("keeps original records when optional retest drafts are orphaned or malformed", () => {
  const run = confirmedTask();
  const retestRequestedAt = "2026-11-25T08:00:00.000Z";
  const failure = { requirementId: "R1", status: "failed", note: "原失败记录", retestRequestedAt };
  const read = (record: Record<string, unknown>) => parseReviewBackup(backupEnvelope({
    activeRunId: run.id, runs: [{ ...run, acceptanceResults: [record] }],
  })).runs[0].acceptanceResults?.[0];
  for (const retestDraft of [null, [], { status: "invalid", note: "草稿" }, { status: "failed", note: 123 }]) {
    expect(read({ ...failure, retestDraft })).toEqual(failure);
  }
  const valid = { status: "passed", note: "草稿" };
  expect(read({ ...failure, retestRequestedAt: undefined, retestDraft: valid })).not.toHaveProperty("retestDraft");
  expect(read({ ...failure, status: "passed", retestRequestedAt: undefined, retestDraft: valid })).not.toHaveProperty("retestDraft");
  expect(read({ ...failure, retestDraft: { ...valid, evidenceUrl: "https://user:password@reports.example.test" } })?.retestDraft)
    .toEqual(valid);
  expect(read({ ...failure, retestDraft: { status: "pending", note: "", evidenceUrl: "https://reports.example.test" } })?.retestDraft)
    .toEqual({ status: "pending", note: "" });
});

test("rejects malformed retest handoff times and handoffs on non-failed entries", () => {
  const run = confirmedTask();
  const time = "2026-11-25T08:00:00.000Z";
  const record = { requirementId: "R1", status: "failed", note: "", repairNote: "调整规则" };
  const readWithRecord = (extensions: Record<string, unknown>) =>
    parseReviewBackup(backupEnvelope({
      activeRunId: run.id,
      runs: [{ ...run, acceptanceResults: [{ ...record, ...extensions }] }],
    }));

  expect(() => readWithRecord({ retestRequestedAt: "invalid" })).toThrow("复测交接时间");
  expect(() => readWithRecord({ retestRequestedAt: 5 })).toThrow("复测交接时间");
  expect(() => readWithRecord({ status: "passed", repairNote: undefined, retestRequestedAt: time }))
    .toThrow("复测交接时间");
  expect(() => readWithRecord({ history: [{ status: "pending", note: "", retestRequestedAt: time }] }))
    .toThrow("复测交接时间");
});

test("preserves advice, model and completed steps on current and historical handoffs in version 1 backups", () => {
  const run = confirmedTask();
  const model = { ...DEFAULT_REVIEW_MODELS.reviewer, viaRelay: true };
  run.acceptanceResults = [{
    requirementId: "R1",
    status: "failed",
    note: "仍可以超限打卡。",
    retestRequestedAt: "2026-11-25T08:00:00.000Z",
    retestAdvice: { model, steps: ["第七次打卡后刷新。\n重新打开入口。"], expected: "页面拒绝第八次打卡。" },
    retestCompletedSteps: [0],
    history: [{
      status: "failed",
      note: "旧版入口仍可点击。",
      retestRequestedAt: "2026-11-24T08:00:00.000Z",
      retestAdvice: {
        model: DEFAULT_REVIEW_MODELS.analyst,
        steps: ["打开计数详情。", "核对按钮状态。"],
        expected: "达到上限时按钮禁用。",
      },
      retestCompletedSteps: [1],
    }],
  }];
  const workspace = { activeRunId: run.id, runs: [run] };
  const backup = serializeReviewBackup(workspace);

  expect(JSON.parse(backup).version).toBe(1);
  expect(parseReviewBackup(backup)).toEqual(workspace);
});

test("normalizes optional completed steps and omits progress without a valid advice", () => {
  const run = confirmedTask();
  const record = {
    requirementId: "R1", status: "failed", note: "", retestRequestedAt: "2026-11-25T08:00:00.000Z",
    retestAdvice: { model: DEFAULT_REVIEW_MODELS.reviewer, steps: ["点击打卡。", "查看记录。"], expected: "页面显示记录。" },
  };
  const read = (extensions: Record<string, unknown>) => parseReviewBackup(backupEnvelope({
    activeRunId: run.id,
    runs: [{ ...run, acceptanceResults: [{ ...record, ...extensions }] }],
  })).runs[0].acceptanceResults?.[0];

  expect(read({ retestCompletedSteps: [1, 0, 1, -1, 2, 0.5, "1"] })).toEqual({ ...record, retestCompletedSteps: [0, 1] });
  for (const invalid of [null, "1", [], [-1, 2], { 0: true }]) {
    expect(read({ retestCompletedSteps: invalid })).toEqual(record);
  }
  expect(read({ retestAdvice: undefined, retestCompletedSteps: [0] })).not.toHaveProperty("retestCompletedSteps");
  expect(read({ history: [{ status: "passed", note: "", retestCompletedSteps: [0] }] })?.history)
    .toEqual([{ status: "passed", note: "" }]);
});

test("rejects advice outside a failed handoff and invalid advice or model data", () => {
  const run = confirmedTask();
  const retestRequestedAt = "2026-11-25T08:00:00.000Z";
  const advice = { model: DEFAULT_REVIEW_MODELS.reviewer, steps: ["点击打卡。"], expected: "页面显示记录。" };
  const read = (extensions: Record<string, unknown>) => parseReviewBackup(backupEnvelope({
    activeRunId: run.id,
    runs: [{ ...run, acceptanceResults: [{ requirementId: "R1", status: "failed", note: "", ...extensions }] }],
  }));

  expect(() => read({ retestAdvice: advice })).toThrow("复测建议所属交接");
  expect(() => read({ history: [{ status: "passed", note: "", retestAdvice: advice }] })).toThrow("复测建议所属交接");
  expect(() => read({ retestRequestedAt, retestAdvice: null })).toThrow("复测建议");
  expect(() => read({ retestRequestedAt, retestAdvice: { ...advice, model: { ...advice.model, provider: "other" } } }))
    .toThrow("历史模型供应商");
  expect(() => read({ retestRequestedAt, retestAdvice: { ...advice, steps: [] } })).toThrow("操作步骤");
  expect(() => read({ retestRequestedAt, retestAdvice: { ...advice, expected: " " } })).toThrow("预期结果");
});

test("preserves manual acceptance completion in version 1 backups", () => {
  const run = confirmedTask();
  run.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "通过复测" }];
  const older = { activeRunId: run.id, runs: [run] };
  expect(parseReviewBackup(backupEnvelope(older)).runs[0].acceptanceCompletedAt).toBeUndefined();

  const completed = { ...run, acceptanceCompletedAt: "2026-11-25T08:00:00.000Z" };
  const workspace = { activeRunId: run.id, runs: [completed] };
  const exported = serializeReviewBackup(workspace);
  expect(JSON.parse(exported).version).toBe(1);
  expect(parseReviewBackup(exported)).toEqual(workspace);
});

test("round-trips an archived completed task's summary in version 1 backups", () => {
  const run = confirmedTask();
  run.archived = true;
  run.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "已实测。" }];
  run.acceptanceCompletedAt = "2026-11-25T08:00:00.000Z";
  const summary = {
    model: { ...DEFAULT_REVIEW_MODELS.reviewer, viaRelay: true },
    text: "已完成阅读次数验收。\n达到上限时入口正确禁用。",
  };
  run.acceptanceSummary = { ...summary, text: "  \n" + summary.text + "\n " };
  const workspace = { activeRunId: run.id, runs: [run] };
  const backup = serializeReviewBackup(workspace);
  expect(JSON.parse(backup).version).toBe(1);
  expect(parseReviewBackup(backup)).toEqual({
    ...workspace, runs: [{ ...run, acceptanceSummary: summary }],
  });
});

test("omits malformed or premature summaries while retaining acceptance data", () => {
  const run = confirmedTask();
  run.acceptanceResults = [{ requirementId: "R1", status: "passed", note: "已实测。" }];
  const model = DEFAULT_REVIEW_MODELS.reviewer;
  const read = (task: RequirementReview, acceptanceSummary: unknown) =>
    parseReviewBackup(backupEnvelope({
      activeRunId: task.id,
      runs: [{ ...task, acceptanceSummary }],
    })).runs[0];

  expect(read(run, { model, text: "尚未人工确认完成。" })).toEqual(run);
  run.acceptanceCompletedAt = "2026-11-25T08:00:00.000Z";
  for (const malformed of [
    null,
    "不是摘要对象",
    { model, text: "  \n  " },
    { model, text: "长".repeat(1201) },
    { model: { ...model, provider: "other" }, text: "已完成。" },
    { model: { ...model, viaRelay: "invalid" }, text: "已完成。" },
  ]) {
    expect(read(run, malformed)).toEqual(run);
  }
});

test("rejects an invalid acceptance completion time or an incomplete set of passed results", () => {
  const run = confirmedTask();
  run.versions[1].draft.requirements.push({
    id: "R2", title: "查看结果", rule: "显示阅读记录", acceptance: "显示本周阅读记录",
  });
  const first = { requirementId: "R1", status: "passed", note: "" };
  const second = { requirementId: "R2", status: "passed", note: "" };
  const readWithCompletion = (overrides: Record<string, unknown>) =>
    parseReviewBackup(backupEnvelope({ activeRunId: run.id, runs: [{
      ...run,
      acceptanceResults: [first, second],
      acceptanceCompletedAt: "2026-11-25T08:00:00.000Z",
      ...overrides,
    }] }));

  expect(() => readWithCompletion({ acceptanceCompletedAt: "invalid" })).toThrow("验收完成时间");
  expect(() => readWithCompletion({ acceptanceResults: [first] })).toThrow("验收完成条件");
  expect(() => readWithCompletion({ acceptanceResults: [first, { ...second, status: "pending" }] }))
    .toThrow("验收完成条件");
  expect(() => readWithCompletion({ acceptanceResults: [first, { ...second, status: "failed" }] }))
    .toThrow("验收完成条件");
  expect(() => readWithCompletion({ approvedAt: undefined, acceptanceResults: undefined }))
    .toThrow("验收完成条件");
});

test("preserves acceptance cases in version 1 backups and accepts older backups without cases", () => {
  const run = confirmedTask();
  const older = { activeRunId: run.id, runs: [run] };
  expect(parseReviewBackup(backupEnvelope(older)).runs[0].acceptancePlan).toBeUndefined();

  const workspace = { activeRunId: run.id, runs: [{ ...run, acceptancePlan }] };
  const exported = serializeReviewBackup(workspace);
  expect(JSON.parse(exported).version).toBe(1);
  expect(parseReviewBackup(exported)).toEqual(workspace);
});

test("rejects acceptance cases with invalid model metadata or unrelated confirmed requirements", () => {
  const run = confirmedTask();
  run.versions[0].draft.requirements.push({
    id: "R2", title: "旧流程", rule: "支持手动重置", acceptance: "点击后计数归零",
  });
  const readWithPlan = (plan: unknown, task = run) =>
    parseReviewBackup(backupEnvelope({ activeRunId: task.id, runs: [{ ...task, acceptancePlan: plan }] }));

  expect(() => readWithPlan(acceptancePlan, { ...run, approvedAt: undefined }))
    .toThrow("验收用例所属确认版本");
  expect(() => readWithPlan({ ...acceptancePlan, model: { provider: "unknown", model: "example" } }))
    .toThrow("历史模型供应商");
  expect(() => readWithPlan({ ...acceptancePlan, cases: [{ ...acceptancePlan.cases[0], requirementId: "R2" }] }))
    .toThrow("须与需求编号一一对应");
});

test("rejects acceptance results for an earlier draft, duplicate requirement IDs, and unapproved tasks", () => {
  const run = confirmedTask();
  run.versions[0].draft.requirements.push({
    id: "R2", title: "旧流程", rule: "支持手动重置", acceptance: "点击后计数归零",
  });
  const record = { requirementId: "R1", status: "passed", note: "" };
  const readWithResults = (acceptanceResults: unknown, task = run) =>
    parseReviewBackup(backupEnvelope({ activeRunId: task.id, runs: [{ ...task, acceptanceResults }] }));

  expect(() => readWithResults([{ ...record, requirementId: "R2" }])).toThrow("验收需求编号");
  expect(() => readWithResults([record, record])).toThrow("验收记录存在重复编号");
  expect(() => readWithResults([record], { ...run, approvedAt: undefined })).toThrow("验收记录所属确认版本");
});

test("rejects malformed acceptance state, note and list", () => {
  const run = confirmedTask();
  const readWithResults = (acceptanceResults: unknown) =>
    parseReviewBackup(backupEnvelope({ activeRunId: run.id, runs: [{ ...run, acceptanceResults }] }));

  expect(() => readWithResults([{ requirementId: "R1", status: "approved", note: "" }])).toThrow("验收状态");
  expect(() => readWithResults([{ requirementId: "R1", status: "passed", note: 5 }])).toThrow("验收备注");
  expect(() => readWithResults({})).toThrow("验收记录");
});

test("rejects malformed acceptance timestamps and history entries", () => {
  const run = confirmedTask();
  const record = { requirementId: "R1", status: "passed", note: "" };
  const readWithRecord = (extensions: Record<string, unknown>) =>
    parseReviewBackup(backupEnvelope({
      activeRunId: run.id,
      runs: [{ ...run, acceptanceResults: [{ ...record, ...extensions }] }],
    }));

  expect(() => readWithRecord({ recordedAt: "invalid" })).toThrow("验收记录时间");
  expect(() => readWithRecord({ history: {} })).toThrow("验收历史");
  expect(() => readWithRecord({ history: [null] })).toThrow("验收历史条目");
  expect(() => readWithRecord({ history: [{ status: "approved", note: "" }] })).toThrow("验收状态");
  expect(() => readWithRecord({ history: [{ status: "failed", note: 3 }] })).toThrow("验收备注");
  expect(() => readWithRecord({ history: [{ status: "failed", note: "", recordedAt: 3 }] }))
    .toThrow("验收记录时间");
});

test("accepts older backups with no archive state and rejects a non-boolean archive state", () => {
  const olderTask = confirmedTask();
  const workspace = { activeRunId: olderTask.id, runs: [olderTask] };
  expect(parseReviewBackup(backupEnvelope(workspace)).runs[0].archived).toBeUndefined();
  const invalidTask = { ...unstartedTask(), archived: "true" };
  expect(() => parseReviewBackup(backupEnvelope({ ...workspace, runs: [olderTask, invalidTask] })))
    .toThrow("任务归档状态");
});

test("backup export and import retain only review data from nested objects", () => {
  const run = confirmedTask();
  const originalVersion = run.versions[1];
  const versionWithCredentials = {
    ...originalVersion,
    analyst: { ...originalVersion.analyst, apiKey: "never-copy-this", baseUrl: "private-proxy" },
    draft: { ...originalVersion.draft, debugHeaders: { token: "never-copy-this" } },
    addressedIssues: [{ ...issue, internalNote: "never-copy-this" }],
  };
  const workspace = { activeRunId: run.id, runs: [run] };
  const workspaceWithCredentials = {
    ...workspace,
    relay: { apiKey: "never-copy-this" },
    runs: [{ ...run, versions: [run.versions[0], versionWithCredentials] }],
  };
  const exported = serializeReviewBackup(workspaceWithCredentials);
  expect(exported).not.toMatch(/apiKey|baseUrl|never-copy-this|private-proxy/);
  expect(parseReviewBackup(exported)).toEqual(workspace);
  expect(parseReviewBackup(backupEnvelope(workspaceWithCredentials))).toEqual(workspace);
});

test("rejects malformed files and unsupported formats even if task data is valid", () => {
  const workspace = { activeRunId: "reading", runs: [confirmedTask()] };
  expect(() => parseReviewBackup("{broken")).toThrow("JSON");
  expect(() => parseReviewBackup(JSON.stringify(workspace))).toThrow("任务备份文件");
  expect(() => parseReviewBackup(backupEnvelope(workspace, 2))).toThrow("无法读取");
});

test("rejects the entire backup when a later task has invalid nested data", () => {
  const broken = { ...unstartedTask(), versions: [{ draft: { summary: "标题待定" } }] };
  expect(() => parseReviewBackup(backupEnvelope({ activeRunId: "reading", runs: [confirmedTask(), broken] })))
    .toThrow("需求条目");
});

test("rejects repeated task, requirement and question identifiers", () => {
  const run = confirmedTask();
  expect(() => parseReviewBackup(backupEnvelope({ activeRunId: null, runs: [run, run] }))).toThrow("重复编号");
  const draft = run.versions[0].draft;
  draft.requirements.push(draft.requirements[0]);
  expect(() => parseReviewBackup(backupEnvelope({ activeRunId: null, runs: [run] }))).toThrow("需求条目存在重复编号");
  draft.requirements.pop();
  draft.questions.push(draft.questions[0]);
  expect(() => parseReviewBackup(backupEnvelope({ activeRunId: null, runs: [run] }))).toThrow("澄清问题存在重复编号");
});

test("rejects approval when the latest version still has an unanswered blocking question", () => {
  const run = confirmedTask();
  const question = run.versions[1].draft.questions[0];
  question.answer = "";
  question.status = "pending";
  expect(() => parseReviewBackup(backupEnvelope({ activeRunId: run.id, runs: [run] }))).toThrow("不满足交付条件");
});

test("merges new tasks only and repeated imports preserve existing data and selection", () => {
  const run = { ...confirmedTask(), archived: true };
  const current = { activeRunId: run.id, runs: [run] };
  const newTask = unstartedTask();
  const imported = { activeRunId: newTask.id, runs: [{ ...run, title: "较早的标题", archived: false }, newTask] };
  const result = mergeReviewBackup(current, imported);
  expect(result).toEqual({ workspace: { activeRunId: run.id, runs: [run, newTask] }, added: 1, skipped: 1 });
  const repeated = mergeReviewBackup(result.workspace, imported);
  expect(repeated.workspace).toBe(result.workspace);
  expect(repeated).toMatchObject({ added: 0, skipped: 2 });
});

test("opens the backed up selection on a fresh browser and preserves an existing new-task screen", () => {
  const first = confirmedTask();
  const second = unstartedTask();
  const blank: ReviewWorkspace = { activeRunId: null, runs: [] };
  expect(mergeReviewBackup(blank, { activeRunId: second.id, runs: [first, second] }).workspace.activeRunId)
    .toBe(second.id);
  expect(mergeReviewBackup(blank, { activeRunId: null, runs: [first, second] }).workspace.activeRunId)
    .toBe(first.id);
  expect(mergeReviewBackup({ activeRunId: null, runs: [first] }, { activeRunId: second.id, runs: [second] }).workspace.activeRunId)
    .toBeNull();
});

test("enforces the file limit using UTF-8 bytes on export and import", () => {
  const largeTask = unstartedTask();
  largeTask.brief = "阅".repeat(Math.ceil(REVIEW_BACKUP_MAX_BYTES / 3));
  const workspace = { activeRunId: largeTask.id, runs: [largeTask] };
  expect(() => serializeReviewBackup(workspace)).toThrow("超过 5 MB");
  expect(() => parseReviewBackup(backupEnvelope(workspace))).toThrow("超过 5 MB");
});
