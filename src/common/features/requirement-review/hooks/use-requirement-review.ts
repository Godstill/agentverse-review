import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { generateId } from "@/common/lib/utils";
import { usePersistedState } from "@/core/hooks/usePersistedState";
import { SupportedAIProvider } from "@/common/types/ai";
import { getAgentRelayConnection } from "@/core/stores/agent-relay.store";
import { LOCAL_AGENT_RELAY_KEY, localAgentRelay } from "@/core/config/local-agent-relay";
import {
  analyzeAndSelfReviewRequirement,
  analyzeRequirement,
  generateAcceptanceCases,
  generateAcceptanceSummary as requestAcceptanceSummary,
  generateRetestAdvice,
  reviewDraft,
  reviseDraft,
} from "../managers/review-model.manager";
import {
  createWorkspaceAcceptanceBriefPreview,
  downloadAcceptanceBriefMarkdown,
  exportAcceptanceSummaryBatchReport,
  exportApprovedReview,
  exportReviewAcceptanceIssues,
  exportWorkspaceAcceptanceBrief,
  exportWorkspaceAcceptanceIssues,
  exportWorkspaceRetestExecution,
} from "../services/review-document";
import { isVersionReadyForApproval } from "../services/review-clarifications";
import {
  completeWorkspaceAcceptances,
  deserializeReviewWorkspace,
  filterReviewRetestQueue,
  getReviewAcceptanceQueues,
  getReviewAcceptanceCompletionTarget,
  getReviewAcceptanceQueueTarget,
  getReviewTaskSummary,
  handoffReviewRepairs,
  isCurrentReviewAcceptanceCompletionTarget,
  isCurrentReviewAcceptanceQueueTarget,
  migrateLegacyReview,
  saveWorkspaceRetestAdvice,
  saveWorkspaceRetestDrafts,
  type ReviewAcceptanceCompletionTarget,
  type ReviewAcceptanceQueueTarget,
} from "../services/review-workspace";
import { compareReviewVersions } from "../services/review-version-diff";
import { cancelInitialReviewJob, retryInitialReviewJob, submitInitialReviewJob } from "../services/initial-review-job-client";
import type { InitialReviewJob } from "../services/initial-review-job-contract";
import { useInitialReviewJob } from "./use-initial-review-job";
import { mergeReviewBackup, parseReviewBackup, REVIEW_BACKUP_MAX_BYTES, serializeReviewBackup } from "../services/review-backup";
import { downloadReviewFile } from "../services/download-review-file";
import {
  countReviewAcceptanceSummaryBatchItems,
  getReviewAcceptanceSummaryInput,
  getReviewAcceptanceSummaryTarget,
  isCurrentReviewAcceptanceSummaryTarget,
  saveWorkspaceAcceptanceSummary,
  type ReviewAcceptanceSummaryTarget,
} from "../services/review-acceptance-summary";
import {
  captureSavedBatchSummary,
  matchesSavedBatchSummary,
  readAcceptanceSummaryBatchCheckpoint,
  writeAcceptanceSummaryBatchCheckpoint,
} from "../services/review-acceptance-summary-batch-checkpoint";
import {
  allReviewAcceptanceItemsPassed,
  getReviewAcceptanceItems,
  ReviewAcceptanceEvidenceError,
  saveReviewAcceptance,
  saveReviewAcceptanceRepair,
  saveReviewRetestAdvice,
  saveReviewRetestDraft,
  setReviewAcceptanceCompleted,
  setReviewAcceptanceRetestRequested,
  setReviewRetestStepCompleted,
} from "../services/review-acceptance";
import {
  DEFAULT_REVIEW_MODELS,
  REVIEW_PROVIDERS,
  REVIEW_ROLES,
  type InitialReviewMode,
  type RequirementReview,
  type ReviewAcceptanceBriefPreview,
  type ReviewAcceptanceResult,
  type ReviewAcceptanceStatus,
  type ReviewModel,
  type ReviewProvider,
  type ReviewRetestDraft,
  type ReviewRetestQueueFilter,
  type ReviewRole,
  type ReviewTaskAcceptanceFilter,
  type ReviewTaskSummary,
  type ReviewVersion,
  type ReviewWorkspace,
} from "../types";

const WORKSPACE_STORAGE = { key: "requirement-review.workspace", version: 1, deserialize: deserializeReviewWorkspace };
const MODEL_STORAGE = { key: "requirement-review.models", version: 1 };
const RETEST_DRAFT_CONFLICT = "复测记录或草稿已变更，请核对当前内容后重试。";
type RunningStep = "analyzing" | "self-reviewing" | "reviewing" | "submitting-initial-review-job" | "waiting-initial-review-job" |
  "cancelling-initial-review-job" |
  "revising" | "clarifying" | "importing" | "generating-cases" |
  "generating-retest-advice" | "generating-retest-advice-batch" | "generating-acceptance-summary" | "generating-acceptance-summary-batch";
type ModelBatchStep = "generating-retest-advice-batch" | "generating-acceptance-summary-batch";
type ModelBatchOutcome = "saved" | "skipped" | "failed";
type ModelBatchProgress = { total: number; saved: number; skipped: number; failed: number; unstarted?: number };

function toggleTaskTarget<T extends { taskId: string }>(previous: T[], target: T): T[] {
  const others = previous.filter((item) => item.taskId !== target.taskId);
  return others.length === previous.length ? [...previous, target] : others;
}

function collectVisibleTaskTargets<T>(
  runs: readonly RequirementReview[], visible: ReadonlySet<string>, getTarget: (run: RequirementReview) => T | undefined,
): T[] {
  return runs.flatMap((run) => {
    if (!visible.has(run.id)) return [];
    const target = getTarget(run);
    return target === undefined ? [] : [target];
  });
}

function restoreLegacyWorkspace(): ReviewWorkspace {
  try {
    return migrateLegacyReview(localStorage.getItem("persisted_state:requirement-review.run:v1"));
  } catch {
    return { activeRunId: null, runs: [] };
  }
}

function matchesTaskAcceptanceFilter(summary: ReviewTaskSummary, filter: ReviewTaskAcceptanceFilter): boolean {
  if (filter === "summary-missing" || filter === "summary-ready") {
    return summary.acceptanceStage === "completed" &&
      Boolean(summary.hasAcceptanceSummary) === (filter === "summary-ready");
  }
  return filter === "all" || summary.acceptanceStage === filter;
}

export function useRequirementReview() {
  const [workspace, setWorkspace, commitWorkspace] = usePersistedState<ReviewWorkspace>(restoreLegacyWorkspace, WORKSPACE_STORAGE);
  const run = workspace.runs.find(({ id }) => id === workspace.activeRunId) ?? null;
  const [taskSearch, setTaskSearch] = useState("");
  const [taskFilter, setTaskFilter] = useState<{ runId?: string; archived: boolean }>();
  const [taskAcceptanceFilter, setTaskAcceptanceFilter] = useState<ReviewTaskAcceptanceFilter>("all");
  const [retestQueueFilter, setRetestQueueFilterState] = useState<ReviewRetestQueueFilter>("all");
  const { repairQueue, retestQueue } = getReviewAcceptanceQueues(workspace.runs);
  const visibleRetestQueue = filterReviewRetestQueue(retestQueue, retestQueueFilter);
  const showArchived = taskFilter && taskFilter.runId === run?.id ? taskFilter.archived : Boolean(run?.archived);
  const search = taskSearch.trim().toLowerCase();
  const taskSummaries = useMemo(() => workspace.runs.map((task) => ({
    summary: getReviewTaskSummary(task),
    archived: Boolean(task.archived),
  })), [workspace.runs]);
  const visibleTasks = useMemo(() => taskSummaries
    .filter(({ summary, archived }) => archived === showArchived &&
      summary.title.toLowerCase().includes(search) &&
      matchesTaskAcceptanceFilter(summary, taskAcceptanceFilter))
    .map(({ summary }) => summary), [taskSummaries, showArchived, search, taskAcceptanceFilter]);
  const canBatchCompleteAcceptance = !showArchived && taskAcceptanceFilter === "ready";
  const visibleCompletionIds = useMemo(() => new Set(canBatchCompleteAcceptance ? visibleTasks.map(({ id }) => id) : []),
    [canBatchCompleteAcceptance, visibleTasks]);
  const canBatchGenerateAcceptanceSummaries = !showArchived &&
    (taskAcceptanceFilter === "completed" || taskAcceptanceFilter === "summary-missing");
  const visibleSummaryIds = useMemo(() => new Set(canBatchGenerateAcceptanceSummaries
    ? visibleTasks.filter(({ hasAcceptanceSummary }) => !hasAcceptanceSummary).map(({ id }) => id) : []),
    [canBatchGenerateAcceptanceSummaries, visibleTasks]);
  const hasVisibleAcceptanceIssues = visibleTasks.some(({ acceptanceStage }) =>
    acceptanceStage === "repair" || acceptanceStage === "retest");
  const visibleCompletedRuns = useMemo(() => {
    const ids = new Set(visibleTasks.filter(({ acceptanceStage }) => acceptanceStage === "completed").map(({ id }) => id));
    return workspace.runs.filter(({ id }) => ids.has(id));
  }, [visibleTasks, workspace.runs]);
  const archivedTaskCount = taskSummaries.filter(({ archived }) => archived).length;
  const [models, setModels] = usePersistedState(DEFAULT_REVIEW_MODELS, MODEL_STORAGE);
  const [keys, setKeys] = useState<Partial<Record<ReviewProvider, string>>>({});
  const [step, setStep] = useState<RunningStep | null>(null);
  const [error, setError] = useState<string>();
  const [backupFeedback, setBackupFeedback] = useState<{ error?: string; notice?: string }>({});
  const [queueSelection, setQueueSelection] = useState<ReviewAcceptanceQueueTarget[]>([]);
  const [acceptanceCompletionSelection, setAcceptanceCompletionSelection] = useState<ReviewAcceptanceCompletionTarget[]>([]);
  const [acceptanceCompletionError, setAcceptanceCompletionError] = useState<string>();
  const visibleCompletionSelection = acceptanceCompletionSelection.filter(({ taskId }) => visibleCompletionIds.has(taskId));
  const [acceptanceSummarySelection, setAcceptanceSummarySelection] = useState<ReviewAcceptanceSummaryTarget[]>([]);
  const visibleSummarySelection = acceptanceSummarySelection.filter(({ taskId }) => visibleSummaryIds.has(taskId));
  const [summaryExecutionProgress, setSummaryExecutionProgress] = useState<ModelBatchProgress>();
  const [acceptanceSummaryBatchError, setAcceptanceSummaryBatchError] = useState<string>();
  const [summaryBatch, setSummaryBatch] = useState(readAcceptanceSummaryBatchCheckpoint);
  const { items: acceptanceSummaryBatchItems, savedSummaries: savedBatchSummaries } = summaryBatch;
  const openableAcceptanceSummaryBatchTaskIds = useMemo<ReadonlySet<string>>(() => {
    const openable = new Set<string>();
    if (!acceptanceSummaryBatchItems.length) return openable;
    const taskIds = new Set(workspace.runs.map(({ id }) => id));
    for (const { taskId } of acceptanceSummaryBatchItems) {
      if (taskIds.has(taskId)) openable.add(taskId);
    }
    return openable;
  }, [acceptanceSummaryBatchItems, workspace.runs]);
  const [acceptanceSummaryBatchId, setAcceptanceSummaryBatchId] = useState(0);
  const runningSummaryBatch = step === "generating-acceptance-summary-batch";
  useEffect(() => {
    if (!runningSummaryBatch) writeAcceptanceSummaryBatchCheckpoint(summaryBatch);
  }, [runningSummaryBatch, summaryBatch]);
  const acceptanceSummaryBatchProgress = useMemo(() => {
    if (!acceptanceSummaryBatchItems.length) return undefined;
    const { saved, skipped, failed, queued } = countReviewAcceptanceSummaryBatchItems(acceptanceSummaryBatchItems);
    const progress: ModelBatchProgress = { total: acceptanceSummaryBatchItems.length, saved, skipped, failed };
    if (!runningSummaryBatch && queued) progress.unstarted = queued;
    return progress;
  }, [acceptanceSummaryBatchItems, runningSummaryBatch]);
  const { retryableSummaryTargets, resumableSummaryTargets } = useMemo(() => {
    const retryableSummaryTargets: ReviewAcceptanceSummaryTarget[] = [];
    const resumableSummaryTargets: ReviewAcceptanceSummaryTarget[] = [];
    if (!visibleSummaryIds.size || !acceptanceSummaryBatchItems.length) {
      return { retryableSummaryTargets, resumableSummaryTargets };
    }
    const tasksById = new Map(workspace.runs.map((task) => [task.id, task]));
    for (const { taskId, status } of acceptanceSummaryBatchItems) {
      if ((status !== "failed" && status !== "queued") || !visibleSummaryIds.has(taskId)) continue;
      const task = tasksById.get(taskId);
      const target = task && getReviewAcceptanceSummaryTarget(task);
      if (!target) continue;
      if (status === "failed") retryableSummaryTargets.push(target);
      else resumableSummaryTargets.push(target);
    }
    return { retryableSummaryTargets, resumableSummaryTargets };
  }, [acceptanceSummaryBatchItems, visibleSummaryIds, workspace.runs]);
  const [acceptanceSummaryStopRequested, setAcceptanceSummaryStopRequested] = useState(false);
  const acceptanceSummaryBatchControl = useRef<{ unstarted: number; stopRequested: boolean } | null>(null);
  const canStopAcceptanceSummaryBatch = runningSummaryBatch &&
    summaryExecutionProgress !== undefined &&
    summaryExecutionProgress.saved + summaryExecutionProgress.skipped + summaryExecutionProgress.failed <
      summaryExecutionProgress.total - 1;
  const batchBriefRuns = useMemo(() => {
    if (!savedBatchSummaries.length) return [];
    const savedById = new Map(savedBatchSummaries.map((saved) => [saved.taskId, saved]));
    return workspace.runs.filter((task) => {
      const saved = savedById.get(task.id);
      return saved && matchesSavedBatchSummary(task, saved);
    });
  }, [workspace.runs, savedBatchSummaries]);
  const repairSelection = queueSelection.filter(({ kind }) => kind === "repair");
  const retestSelection = queueSelection.filter(({ kind }) => kind === "retest");
  const retestDraftSelection = queueSelection.filter(({ kind }) => kind === "retest-draft");
  const [repairHandoffError, setRepairHandoffError] = useState<string>();
  const [retestDraftBatchError, setRetestDraftBatchError] = useState<string>();
  const [retestBatchProgress, setRetestBatchProgress] = useState<ModelBatchProgress>();
  const [retestBatchError, setRetestBatchError] = useState<string>();
  const [selection, setSelection] = useState<{ version: ReviewVersion; ids: string[] }>();
  const busy = useRef(false);
  const latest = run?.versions[run.versions.length - 1];
  const pendingJobId = !latest && !run?.archived && !run?.initialReviewCancelled ? run?.initialReviewJobId : undefined;
  const pendingJobTaskId = pendingJobId ? run?.id : undefined;
  const initialReviewJob = useInitialReviewJob(pendingJobId);
  const jobSnapshot = initialReviewJob.snapshot;
  const initialReviewCancelled = Boolean(run?.initialReviewCancelled || jobSnapshot?.status === "cancelled");
  const canCancelInitialReview = !step && (jobSnapshot?.status === "queued" || jobSnapshot?.status === "running");
  const backendStep: RunningStep | null = pendingJobId && !initialReviewJob.queryError &&
    (!jobSnapshot || jobSnapshot.status === "queued" || jobSnapshot.status === "running" || jobSnapshot.status === "succeeded")
    ? jobSnapshot?.status === "running" ? jobSnapshot.stage : "waiting-initial-review-job"
    : null;

  const applyInitialReviewResult = useCallback((taskId: string, snapshot: InitialReviewJob) => {
    if (snapshot.status !== "succeeded" && snapshot.status !== "cancelled") return;
    setWorkspace((previous) => {
      const task = previous.runs.find(({ id }) => id === taskId);
      if (!task || task.archived || task.versions.length || task.initialReviewCancelled || task.initialReviewJobId !== snapshot.id) return previous;
      const result: RequirementReview = snapshot.status === "cancelled"
        ? { ...task, initialReviewCancelled: true }
        : { ...task, versions: [snapshot.version] };
      return {
        ...previous,
        runs: previous.runs.map((entry) => entry === task ? result : entry),
      };
    });
  }, [setWorkspace]);

  useEffect(() => {
    if (jobSnapshot && pendingJobTaskId) applyInitialReviewResult(pendingJobTaskId, jobSnapshot);
  }, [applyInitialReviewResult, jobSnapshot, pendingJobTaskId]);
  const issues = latest?.review?.issues ?? [];
  const selectedIds = selection && selection.version === latest
    ? selection.ids
    : issues.filter((issue) => issue.severity === "blocking").map((issue) => issue.id);
  const blockingCount = issues.filter((issue) => issue.severity === "blocking").length;
  const unansweredBlockingCount = latest?.draft.questions.filter((question) => question.blocking && question.status === "pending").length ?? 0;
  const unappliedAnswerCount = latest?.draft.questions.filter((question) => question.status === "answered").length ?? 0;
  const canApprove = !run?.archived && !run?.approvedAt && isVersionReadyForApproval(latest);
  const acceptanceItems = getReviewAcceptanceItems(run);
  const canCompleteAcceptance = !run?.archived && !run?.acceptanceCompletedAt &&
    allReviewAcceptanceItemsPassed(acceptanceItems);
  const acceptanceSummaryInput = run && !run.archived ? getReviewAcceptanceSummaryInput(run) : undefined;
  const acceptanceCounts = { passed: 0, failed: 0, pending: 0 };
  for (const item of acceptanceItems) acceptanceCounts[item.status] += 1;

  useEffect(() => {
    setQueueSelection((previous) => {
      const available = previous.filter((target) => {
        const task = workspace.runs.find(({ id }) => id === target.taskId);
        return task && isCurrentReviewAcceptanceQueueTarget(task, target);
      });
      return available.length === previous.length ? previous : available;
    });
  }, [workspace.runs]);

  useEffect(() => {
    function retainVisibleTargets<T extends { taskId: string }>(
      previous: T[], visible: ReadonlySet<string>, isCurrent: (run: RequirementReview, target: T) => boolean,
    ): T[] {
      const valid = previous.filter((target) => {
        if (!visible.has(target.taskId)) return false;
        const task = workspace.runs.find(({ id }) => id === target.taskId);
        return task && isCurrent(task, target);
      });
      return valid.length === previous.length ? previous : valid;
    }

    setAcceptanceCompletionSelection((previous) =>
      retainVisibleTargets(previous, visibleCompletionIds, isCurrentReviewAcceptanceCompletionTarget));
    setAcceptanceSummarySelection((previous) =>
      retainVisibleTargets(previous, visibleSummaryIds, isCurrentReviewAcceptanceSummaryTarget));
  }, [workspace.runs, visibleCompletionIds, visibleSummaryIds]);

  function updateRun(previous: ReviewWorkspace, current: RequirementReview, activate = false): ReviewWorkspace {
    return {
      activeRunId: activate ? current.id : previous.activeRunId,
      runs: previous.runs.some(({ id }) => id === current.id)
        ? previous.runs.map((entry) => entry.id === current.id && !entry.archived ? current : entry)
        : [current, ...previous.runs],
    };
  }

  function setRun(current: RequirementReview, activate = false) {
    setWorkspace((previous) => updateRun(previous, current, activate));
  }

  function credentials(role: ReviewRole, relay = getAgentRelayConnection()): { model: ReviewModel; apiKey: string } {
    if (relay) {
      return {
        model: { provider: SupportedAIProvider.OPENAI, model: relay.model, viaRelay: true },
        apiKey: relay.apiKey,
      };
    }
    const model = { ...models[role], model: models[role].model.trim() };
    const provider = REVIEW_PROVIDERS[model.provider].label;
    const apiKey = keys[model.provider]?.trim();
    if (!model.model) throw new Error("请填写" + REVIEW_ROLES[role] + "的模型 ID。");
    if (!apiKey) throw new Error("请填写 " + provider + " API Key。");
    return { model, apiKey };
  }

  async function execute(job: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setError(undefined);
    try {
      await job();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "此次操作失败，请重试。");
    } finally {
      setStep(null);
      busy.current = false;
    }
  }

  async function reviewVersion(current: RequirementReview, version: ReviewVersion) {
    const reviewer = credentials("reviewer");
    setStep("reviewing");
    const issues = await reviewDraft(current.brief, version.draft, reviewer.model, reviewer.apiKey);
    setRun({
      ...current,
      versions: [...current.versions.slice(0, -1), { ...version, review: { reviewer: reviewer.model, issues } }],
    });
  }

  function start(title: string, brief: string, initialReviewMode: InitialReviewMode = "independent") {
    if (run?.archived || latest || initialReviewCancelled || !title.trim() || !brief.trim()) return;
    if (pendingJobId && jobSnapshot?.status !== "failed") return;
    void execute(async () => {
      if (pendingJobId) {
        setStep("submitting-initial-review-job");
        await retryInitialReviewJob(pendingJobId);
        initialReviewJob.refresh();
        return;
      }

      const previousSubmissionKey = run?.initialReviewSubmissionKey;
      const relay = previousSubmissionKey ? undefined : getAgentRelayConnection();
      const mode = run ? run.initialReviewMode ?? "independent" : initialReviewMode;
      let current: RequirementReview = run ?? {
        id: generateId(), title: title.trim(), brief: brief.trim(), versions: [],
        ...(mode === "self-review" ? { initialReviewMode: mode } : {}),
      };
      if (previousSubmissionKey || (relay?.apiKey === LOCAL_AGENT_RELAY_KEY && relay.protocol === "responses" && relay.model === localAgentRelay?.model)) {
        setStep("submitting-initial-review-job");
        const taskId = current.id;
        let key = /^[a-zA-Z0-9._:-]{1,128}$/.test(taskId) ? taskId : generateId();
        let canSubmit = false;
        let recoveringSubmission = false;
        try {
          commitWorkspace((previous) => {
            const saved = previous.runs.find(({ id }) => id === taskId);
            if (saved?.archived || saved?.versions.length || saved?.initialReviewJobId) return previous;
            canSubmit = true;
            if (saved?.initialReviewSubmissionKey) {
              recoveringSubmission = true;
              current = saved;
              key = saved.initialReviewSubmissionKey;
              return previous;
            }
            current = { ...(saved ?? current), initialReviewSubmissionKey: key };
            return updateRun(previous, current, true);
          });
        } catch {
          throw new Error("无法保存后台任务的提交记录，请检查本地存储空间或权限。");
        }
        if (!canSubmit) return;
        const submitted = await submitInitialReviewJob({ title: current.title, brief: current.brief, mode: current.initialReviewMode ?? "independent" }, key);
        if (!submitted && recoveringSubmission) throw new Error("此任务正在等待确认提交，请启动接受该任务的本机评审服务后重试。");
        let updated = false;
        try {
          commitWorkspace((previous) => {
            const saved = previous.runs.find(({ id }) => id === taskId);
            if (!saved || saved.archived || saved.versions.length || saved.initialReviewSubmissionKey !== key) return previous;
            current = { ...saved, initialReviewJobId: submitted?.id, initialReviewSubmissionKey: undefined };
            updated = true;
            return updateRun(previous, current);
          });
        } catch {
          throw new Error("无法保存后台任务的确认结果，请检查本地存储后重试。");
        }
        if (submitted || !updated) return;
      }
      const analyst = credentials("analyst", relay);
      if (mode !== "self-review") credentials("reviewer");
      setRun(current, true);
      if (mode === "self-review") {
        setStep("self-reviewing");
        const { draft, issues } = await analyzeAndSelfReviewRequirement(current, analyst.model, analyst.apiKey);
        setRun({ ...current, versions: [{ draft, analyst: analyst.model, addressedIssues: [], review: { reviewer: analyst.model, issues } }] });
        return;
      }

      setStep("analyzing");
      const draft = await analyzeRequirement(current, analyst.model, analyst.apiKey);
      const version = { draft, analyst: analyst.model, addressedIssues: [] };
      const next = { ...current, versions: [version] };
      setRun(next);
      await reviewVersion(next, version);
    });
  }

  function cancelInitialReview() {
    if (!canCancelInitialReview || !pendingJobId || !pendingJobTaskId) return;
    void execute(async () => {
      setStep("cancelling-initial-review-job");
      const snapshot = await cancelInitialReviewJob(pendingJobId);
      if (snapshot.status === "cancelled" || snapshot.status === "succeeded") {
        applyInitialReviewResult(pendingJobTaskId, snapshot);
      } else {
        initialReviewJob.refresh();
      }
    });
  }

  function retryReview() {
    if (!run || run.archived || !latest || latest.review || run.approvedAt || unappliedAnswerCount) return;
    void execute(() => reviewVersion(run, latest));
  }

  function submitRevision() {
    if (!run || run.archived || !latest?.review || run.approvedAt || unappliedAnswerCount) return;
    const addressedIssues = issues.filter((issue) => selectedIds.includes(issue.id));
    if (!addressedIssues.length) return;

    void execute(async () => {
      const analyst = credentials("analyst");
      credentials("reviewer");
      setStep("revising");
      const draft = await reviseDraft(run.brief, latest.draft, addressedIssues, analyst.model, analyst.apiKey);
      const version = { draft, analyst: analyst.model, addressedIssues };
      const next = { ...run, versions: [...run.versions, version] };
      setRun(next);
      await reviewVersion(next, version);
    });
  }

  function saveQuestionAnswer(id: string, answer: string) {
    if (!run || run.archived || !latest || run.approvedAt || busy.current) return;
    const question = latest.draft.questions.find((item) => item.id === id);
    const trimmed = answer.trim();
    if (!question || !trimmed || trimmed === question.answer) return;
    setError(undefined);
    setRun({
      ...run,
      versions: [...run.versions.slice(0, -1), {
        ...latest,
        draft: {
          ...latest.draft,
          questions: latest.draft.questions.map((item) => item.id === id ? { ...item, answer: trimmed, status: "answered" } : item),
        },
      }],
    });
  }

  function applyClarifications() {
    if (!run || run.archived || !latest || !unappliedAnswerCount || run.approvedAt) return;
    void execute(async () => {
      const analyst = credentials("analyst");
      credentials("reviewer");
      setStep("clarifying");
      const draft = await reviseDraft(run.brief, latest.draft, [], analyst.model, analyst.apiKey, "answers");
      const version = { draft, analyst: analyst.model, addressedIssues: [] };
      const next = { ...run, versions: [...run.versions, version] };
      setRun(next);
      await reviewVersion(next, version);
    });
  }

  function approve() {
    if (!run || !canApprove || busy.current) return;
    setRun({ ...run, approvedAt: new Date().toISOString() });
  }

  function reset() {
    if (busy.current) return false;
    setWorkspace((previous) => ({ ...previous, activeRunId: null }));
    setSelection(undefined);
    setError(undefined);
    return true;
  }

  function selectTask(id: string, options?: { preserveTaskScope?: boolean }) {
    if (busy.current || !workspace.runs.some((entry) => entry.id === id)) return false;
    setWorkspace((previous) => ({ ...previous, activeRunId: id }));
    if (options?.preserveTaskScope) setTaskFilter({ runId: id, archived: showArchived });
    setSelection(undefined);
    setError(undefined);
    return true;
  }

  function setTaskArchived(archived: boolean) {
    if (!run || busy.current || Boolean(run.archived) === archived) return;
    setError(undefined);
    try {
      commitWorkspace((previous) => ({
        ...previous,
        runs: previous.runs.map((entry) => entry.id === run.id ? { ...entry, archived } : entry),
      }));
      setTaskFilter(undefined);
      setSelection(undefined);
    } catch {
      setError("无法保存任务状态，请检查浏览器存储空间或权限。");
    }
  }

  function generateAcceptancePlan() {
    if (!run?.approvedAt || run.archived || run.acceptanceCompletedAt || !latest || !acceptanceItems.length) return;

    void execute(async () => {
      const { model, apiKey } = credentials("reviewer");
      setStep("generating-cases");
      const cases = await generateAcceptanceCases(latest.draft, model, apiKey);
      let saved = false;
      try {
        commitWorkspace((previous) => {
          const target = previous.runs.find(({ id }) => id === run.id);
          if (!target || target.archived || target.acceptanceCompletedAt || target.approvedAt !== run.approvedAt ||
              target.versions.length !== run.versions.length) return previous;

          saved = true;
          return {
            ...previous,
            runs: previous.runs.map((entry) => entry === target ? { ...entry, acceptancePlan: { model, cases } } : entry),
          };
        });
      } catch {
        throw new Error("无法保存验收用例，请检查浏览器存储空间或权限。");
      }
      if (!saved) throw new Error("任务状态已变更，请检查任务后重新生成验收用例。");
    });
  }

  function persistAcceptance(update: (stored: RequirementReview) => RequirementReview): boolean {
    if (!run?.approvedAt || run.archived) return false;
    let saved = false;
    commitWorkspace((previous) => {
      if (previous.activeRunId !== run.id) return previous;
      const stored = previous.runs.find((item) => item.id === run.id);
      if (!stored || stored.approvedAt !== run.approvedAt || stored.versions.length !== run.versions.length ||
          stored.acceptanceCompletedAt !== run.acceptanceCompletedAt) return previous;
      const updated = update(stored);
      if (updated === stored) return previous;
      saved = true;
      return { ...previous, runs: previous.runs.map((item) => item.id === run.id ? updated : item) };
    });
    return saved;
  }

  function commitAcceptance(update: (stored: RequirementReview) => RequirementReview, conflictMessage?: string): boolean {
    if (busy.current) return false;
    setError(undefined);
    try {
      const saved = persistAcceptance(update);
      if (!saved && conflictMessage) setError(conflictMessage);
      return saved;
    } catch (failure) {
      setError(failure instanceof ReviewAcceptanceEvidenceError
        ? failure.message
        : "无法保存验收记录，请检查浏览器存储空间或权限。");
      return false;
    }
  }

  function generateAcceptanceRetestAdvice(requirementId: string) {
    if (!run?.approvedAt || run.archived || run.acceptanceCompletedAt) return;
    const failure = acceptanceItems.find((item) =>
      item.requirementId === requirementId && item.status === "failed" && item.retestRequestedAt);
    if (!failure) return;

    void execute(async () => {
      const { model, apiKey } = credentials("reviewer");
      setStep("generating-retest-advice");
      const advice = await generateRetestAdvice(failure, model, apiKey);
      let saved: boolean;
      try {
        saved = persistAcceptance((stored) => saveReviewRetestAdvice(stored, failure, { ...advice, model }));
      } catch {
        throw new Error("无法保存复测建议，请检查浏览器存储空间或权限。");
      }
      if (!saved) throw new Error("验收记录已变更，请根据当前失败重新生成复测建议。");
    });
  }

  function commitFailure(
    requirementId: string,
    update: (stored: RequirementReview, failure: ReviewAcceptanceResult) => RequirementReview,
    conflictMessage?: string,
  ): boolean {
    const failure = acceptanceItems.find((item) => item.requirementId === requirementId);
    return failure ? commitAcceptance((stored) => update(stored, failure), conflictMessage) : false;
  }

  function toggleQueueSelection(kind: ReviewAcceptanceQueueTarget["kind"], taskId: string, requirementId: string) {
    if (busy.current) return;
    if (kind !== "repair") {
      const visibleKind = retestQueueFilter === "drafts" ? "retest-draft" : "retest";
      if (kind !== visibleKind || !visibleRetestQueue.some((item) =>
        item.taskId === taskId && item.requirementId === requirementId)) return;
    }
    const task = workspace.runs.find(({ id }) => id === taskId);
    const target = task && getReviewAcceptanceQueueTarget(task, requirementId, kind);
    if (!target) return;

    if (kind === "repair") setRepairHandoffError(undefined);
    else if (kind === "retest-draft") setRetestDraftBatchError(undefined);
    else setRetestBatchError(undefined);
    setQueueSelection((previous) => {
      const others = previous.filter((item) => item.kind !== kind || item.taskId !== taskId || item.requirementId !== requirementId);
      return others.length === previous.length ? [...previous, target] : others;
    });
  }

  function setRetestQueueFilter(filter: ReviewRetestQueueFilter) {
    if (busy.current || filter === retestQueueFilter) return;
    setRetestQueueFilterState(filter);
    setQueueSelection((previous) => previous.filter(({ kind }) => kind === "repair"));
  }

  function persistWorkspaceUpdate(update: (stored: ReviewWorkspace) => ReviewWorkspace): boolean {
    let saved = false;
    commitWorkspace((previous) => {
      const updated = update(previous);
      saved = updated !== previous;
      return updated;
    });
    return saved;
  }

  function toggleAcceptanceCompletion(taskId: string) {
    if (busy.current || !visibleCompletionIds.has(taskId)) return;
    const task = workspace.runs.find(({ id }) => id === taskId);
    const target = task && getReviewAcceptanceCompletionTarget(task);
    if (!target) return;

    setAcceptanceCompletionError(undefined);
    setAcceptanceCompletionSelection((previous) => toggleTaskTarget(previous, target));
  }

  function toggleAcceptanceSummary(taskId: string) {
    if (busy.current || !visibleSummaryIds.has(taskId)) return;
    const task = workspace.runs.find(({ id }) => id === taskId);
    const target = task && getReviewAcceptanceSummaryTarget(task);
    if (!target) return;

    setAcceptanceSummaryBatchError(undefined);
    setAcceptanceSummarySelection((previous) => toggleTaskTarget(previous, target));
  }

  function setVisibleAcceptanceCompletionSelection(selected: boolean) {
    if (busy.current) return;
    setAcceptanceCompletionError(undefined);
    setAcceptanceCompletionSelection(selected
      ? collectVisibleTaskTargets(workspace.runs, visibleCompletionIds, getReviewAcceptanceCompletionTarget)
      : []);
  }

  function setVisibleAcceptanceSummarySelection(selected: boolean) {
    if (busy.current) return;
    setAcceptanceSummaryBatchError(undefined);
    setAcceptanceSummarySelection(selected
      ? collectVisibleTaskTargets(workspace.runs, visibleSummaryIds, getReviewAcceptanceSummaryTarget)
      : []);
  }

  function completeSelectedAcceptances(): boolean {
    if (busy.current || !visibleCompletionSelection.length) return false;
    setAcceptanceCompletionError(undefined);
    try {
      const saved = persistWorkspaceUpdate((stored) => completeWorkspaceAcceptances(stored, visibleCompletionSelection));
      setAcceptanceCompletionSelection([]);
      if (!saved) setAcceptanceCompletionError("所选验收结果已变更，请核对后重新勾选。");
      return saved;
    } catch {
      setAcceptanceCompletionError("无法批量确认验收，请检查浏览器存储空间或权限。");
      return false;
    }
  }

  function commitQueueBatch(kind: "repair" | "retest-draft"): boolean {
    const repairing = kind === "repair";
    const selected = repairing ? repairSelection : retestDraftSelection;
    if (busy.current || !selected.length || (!repairing && retestQueueFilter !== "drafts")) return false;

    const setBatchError = repairing ? setRepairHandoffError : setRetestDraftBatchError;
    const update = repairing ? handoffReviewRepairs : saveWorkspaceRetestDrafts;
    setBatchError(undefined);
    try {
      const saved = persistWorkspaceUpdate((stored) => update(stored, selected));
      setQueueSelection((previous) => previous.filter((item) => item.kind !== kind));
      if (!saved) setBatchError(repairing
        ? "所选验收记录已变更，请核对后重新勾选。"
        : "所选复测记录或草稿已变更，请核对后重新勾选。");
      return saved;
    } catch {
      setBatchError(repairing ? "无法保存批量交接，请检查浏览器存储空间或权限。"
        : "无法批量保存复测结果，请检查浏览器存储空间或权限。");
      return false;
    }
  }

  function matchesStoredTask(taskId: string, matches: (task: RequirementReview) => boolean): boolean {
    let current = false;
    commitWorkspace((stored) => {
      const task = stored.runs.find(({ id }) => id === taskId);
      current = Boolean(task && matches(task));
      return stored;
    });
    return current;
  }

  async function requestQueuedRetestAdvice(
    target: ReviewAcceptanceQueueTarget,
    model: ReviewModel,
    apiKey: string,
  ): Promise<"saved" | "skipped"> {
    if (!matchesStoredTask(target.taskId, (task) => isCurrentReviewAcceptanceQueueTarget(task, target))) return "skipped";

    const advice = await generateRetestAdvice(target.failure, model, apiKey);
    const saved = persistWorkspaceUpdate((stored) => saveWorkspaceRetestAdvice(stored, target, { ...advice, model }));
    return saved ? "saved" : "skipped";
  }

  async function requestQueuedAcceptanceSummary(
    target: ReviewAcceptanceSummaryTarget,
    model: ReviewModel,
    apiKey: string,
  ): Promise<"saved" | "skipped"> {
    if (!matchesStoredTask(target.taskId, (task) => isCurrentReviewAcceptanceSummaryTarget(task, target))) return "skipped";

    const text = await requestAcceptanceSummary(target.input, model, apiKey);
    const summary = { model, text };
    const saved = persistWorkspaceUpdate((stored) => saveWorkspaceAcceptanceSummary(stored, target, summary));
    if (saved) {
      const result = captureSavedBatchSummary(target, summary);
      setSummaryBatch((previous) => ({ ...previous, savedSummaries: [...previous.savedSummaries, result] }));
    }
    return saved ? "saved" : "skipped";
  }

  function runReviewModelBatch<T>({
    targets, batchStep, request, setProgress, setBatchError, clearSelection, onStart, onItemStatus,
    keepProgressOnCredentialError = false,
  }: {
    targets: readonly T[];
    batchStep: ModelBatchStep;
    request: (target: T, model: ReviewModel, apiKey: string) => Promise<"saved" | "skipped">;
    setProgress: (progress?: ModelBatchProgress) => void;
    setBatchError: (error?: string) => void;
    clearSelection: (target: T) => void;
    onStart?: () => void;
    onItemStatus?: (target: T, status: "running" | ModelBatchOutcome) => void;
    keepProgressOnCredentialError?: boolean;
  }) {
    if (!targets.length || busy.current) return;
    void execute(async () => {
      setBatchError(undefined);
      if (!keepProgressOnCredentialError) setProgress(undefined);
      let connection: ReturnType<typeof credentials>;
      try {
        connection = credentials("reviewer");
      } catch (failure) {
        setBatchError(failure instanceof Error ? failure.message : "无法读取模型设置。");
        return;
      }
      setStep(batchStep);
      const { model, apiKey } = connection;
      let progress: ModelBatchProgress = { total: targets.length, saved: 0, skipped: 0, failed: 0 };
      setProgress(progress);
      onStart?.();
      const summaryBatchControl = batchStep === "generating-acceptance-summary-batch"
        ? { unstarted: targets.length, stopRequested: false } : null;
      if (summaryBatchControl) acceptanceSummaryBatchControl.current = summaryBatchControl;

      try {
        for (const target of targets) {
          if (summaryBatchControl?.stopRequested) break;
          if (summaryBatchControl) summaryBatchControl.unstarted -= 1;

          onItemStatus?.(target, "running");
          let outcome: ModelBatchOutcome;
          try {
            outcome = await request(target, model, apiKey);
          } catch {
            outcome = "failed";
          }
          if (outcome !== "failed") clearSelection(target);
          onItemStatus?.(target, outcome);
          progress = { ...progress, [outcome]: progress[outcome] + 1 };
          setProgress(progress);
        }
      } finally {
        if (summaryBatchControl) {
          acceptanceSummaryBatchControl.current = null;
          setAcceptanceSummaryStopRequested(false);
        }
      }
    });
  }

  function generateSelectedRetestAdvice() {
    if (retestQueueFilter === "drafts") return;
    runReviewModelBatch({
      targets: retestSelection,
      batchStep: "generating-retest-advice-batch",
      request: requestQueuedRetestAdvice,
      setProgress: setRetestBatchProgress,
      setBatchError: setRetestBatchError,
      clearSelection: (target) => setQueueSelection((previous) => previous.filter((item) => item !== target)),
    });
  }

  function startAcceptanceSummaryBatch(
    targets: readonly ReviewAcceptanceSummaryTarget[],
    mode: "new" | "existing" = "new",
  ) {
    if (busy.current || !targets.length) return;
    if (mode === "new") setSummaryBatch({ items: [], savedSummaries: [] });
    runReviewModelBatch({
      targets,
      batchStep: "generating-acceptance-summary-batch",
      request: requestQueuedAcceptanceSummary,
      setProgress: setSummaryExecutionProgress,
      setBatchError: setAcceptanceSummaryBatchError,
      keepProgressOnCredentialError: mode !== "new",
      clearSelection: ({ taskId }) => setAcceptanceSummarySelection((previous) => previous.filter((item) => item.taskId !== taskId)),
      onStart: mode === "new" ? () => {
        setAcceptanceSummaryBatchId((id) => id + 1);
        setSummaryBatch({
          items: targets.map(({ taskId, input }) => ({ taskId, title: input.title, status: "queued" })),
          savedSummaries: [],
        });
      } : undefined,
      onItemStatus: ({ taskId }, status) => setSummaryBatch((previous) => ({
        ...previous,
        items: previous.items.map((item) => item.taskId === taskId ? { ...item, status } : item),
      })),
    });
  }

  function generateSelectedAcceptanceSummaries() {
    startAcceptanceSummaryBatch(visibleSummarySelection);
  }

  function retryFailedAcceptanceSummaries() {
    startAcceptanceSummaryBatch(retryableSummaryTargets, "existing");
  }

  function continueUnstartedAcceptanceSummaries() {
    if (!acceptanceSummaryBatchProgress?.unstarted) return;
    startAcceptanceSummaryBatch(resumableSummaryTargets, "existing");
  }

  function stopAcceptanceSummaryBatch() {
    const control = acceptanceSummaryBatchControl.current;
    if (!control || !control.unstarted || control.stopRequested) return;

    control.stopRequested = true;
    setAcceptanceSummaryStopRequested(true);
  }

  function generateAcceptanceSummary() {
    const input = acceptanceSummaryInput;
    if (!input) return;
    const snapshot = JSON.stringify(input);

    void execute(async () => {
      const { model, apiKey } = credentials("reviewer");
      setStep("generating-acceptance-summary");
      const text = await requestAcceptanceSummary(input, model, apiKey);
      let saved: boolean;
      try {
        saved = persistAcceptance((stored) => {
          if (stored.archived || JSON.stringify(getReviewAcceptanceSummaryInput(stored)) !== snapshot) return stored;
          return { ...stored, acceptanceSummary: { model, text } };
        });
      } catch {
        throw new Error("无法保存验收交付摘要，请检查浏览器存储空间或权限。");
      }
      if (!saved) throw new Error("验收状态或记录已变更，请确认当前任务后重新生成交付摘要。");
    });
  }

  function exportBackup() {
    if (busy.current || !workspace.runs.length) return;
    setBackupFeedback({});
    try {
      const text = serializeReviewBackup(workspace);
      downloadReviewFile(text, "需求评审台-任务备份.json", "application/json;charset=utf-8");
    } catch (failure) {
      setBackupFeedback({ error: failure instanceof Error ? failure.message : "无法导出任务备份。" });
    }
  }

  async function importBackup(file: File) {
    if (busy.current) return;
    busy.current = true;
    setStep("importing");
    setBackupFeedback({});
    try {
      if (file.size > REVIEW_BACKUP_MAX_BYTES) throw new Error("任务备份不能超过 5 MB。");
      const imported = parseReviewBackup(await file.text());
      let notice = "";
      try {
        commitWorkspace((previous) => {
          const result = mergeReviewBackup(previous, imported);
          notice = `已导入 ${result.added} 项任务，跳过 ${result.skipped} 项已有任务。`;
          return result.workspace;
        });
      } catch {
        throw new Error("无法保存任务到此浏览器，请检查本地存储空间或权限。");
      }
      setBackupFeedback({ notice });
    } catch (failure) {
      setBackupFeedback({ error: failure instanceof Error ? failure.message : "无法读取任务备份。" });
    } finally {
      setStep(null);
      busy.current = false;
    }
  }

  return {
    run, latest, models, keys, step: step ?? backendStep,
    error: error ?? (step === "submitting-initial-review-job" ? undefined
      : jobSnapshot?.status === "failed" ? jobSnapshot.error : initialReviewJob.queryError),
    retryInitialReviewQuery: initialReviewJob.retryQuery,
    initialReviewCancelled, canCancelInitialReview, cancelInitialReview,
    selectedIds, blockingCount,
    tasks: taskSummaries.map(({ summary }) => summary),
    canBatchCompleteAcceptance,
    visibleAcceptanceCompletionCount: visibleCompletionIds.size,
    selectedAcceptanceCompletionIds: visibleCompletionSelection.map(({ taskId }) => taskId),
    toggleAcceptanceCompletion, setVisibleAcceptanceCompletionSelection, completeSelectedAcceptances, acceptanceCompletionError,
    canBatchGenerateAcceptanceSummaries,
    visibleAcceptanceSummaryCount: visibleSummaryIds.size,
    selectedAcceptanceSummaryIds: visibleSummarySelection.map(({ taskId }) => taskId),
    toggleAcceptanceSummary, setVisibleAcceptanceSummarySelection, generateSelectedAcceptanceSummaries,
    acceptanceSummaryBatchProgress, acceptanceSummaryBatchError, acceptanceSummaryBatchItems, acceptanceSummaryBatchId,
    openableAcceptanceSummaryBatchTaskIds,
    retryableAcceptanceSummaryBatchCount: retryableSummaryTargets.length, retryFailedAcceptanceSummaries,
    resumableAcceptanceSummaryBatchCount: acceptanceSummaryBatchProgress?.unstarted ? resumableSummaryTargets.length : 0,
    continueUnstartedAcceptanceSummaries,
    canStopAcceptanceSummaryBatch, acceptanceSummaryStopRequested, stopAcceptanceSummaryBatch,
    hasAcceptanceSummaryBatchBrief: step === null && batchBriefRuns.length > 0,
    repairQueue, retestQueue: visibleRetestQueue, retestQueueTotal: retestQueue.length,
    retestQueueFilter, setRetestQueueFilter,
    selectedRepairItems: repairSelection.map(({ taskId, requirementId }) => ({ taskId, requirementId })),
    toggleRepairSelection: (taskId: string, requirementId: string) => toggleQueueSelection("repair", taskId, requirementId),
    handoffSelectedRepairs: () => commitQueueBatch("repair"), repairHandoffError,
    selectedRetestItems: retestSelection.map(({ taskId, requirementId }) => ({ taskId, requirementId })),
    toggleRetestSelection: (taskId: string, requirementId: string) => toggleQueueSelection("retest", taskId, requirementId),
    generateSelectedRetestAdvice, retestBatchProgress, retestBatchError,
    selectedRetestDraftItems: retestDraftSelection.map(({ taskId, requirementId }) => ({ taskId, requirementId })),
    toggleRetestDraftSelection: (taskId: string, requirementId: string) => toggleQueueSelection("retest-draft", taskId, requirementId),
    saveSelectedRetestDrafts: () => commitQueueBatch("retest-draft"), retestDraftBatchError,
    visibleTasks, hasVisibleAcceptanceIssues, activeTaskCount: workspace.runs.length - archivedTaskCount, archivedTaskCount,
    hasVisibleCompletedAcceptance: visibleCompletedRuns.length > 0,
    showArchived, setShowArchived: (archived: boolean) => setTaskFilter({ runId: run?.id, archived }),
    taskSearch, setTaskSearch, taskAcceptanceFilter, setTaskAcceptanceFilter, setTaskArchived,
    acceptanceItems, acceptanceCounts, canCompleteAcceptance, generateAcceptancePlan, generateAcceptanceRetestAdvice,
    canGenerateAcceptanceSummary: Boolean(acceptanceSummaryInput), generateAcceptanceSummary,
    saveAcceptance(requirementId: string, status: ReviewAcceptanceStatus, note: string, evidenceUrl?: string) {
      const attempt = acceptanceItems.find((item) => item.requirementId === requirementId);
      if (!attempt) return false;
      return commitAcceptance(
        (stored) => saveReviewAcceptance(stored, attempt, status, note, evidenceUrl),
        attempt.retestRequestedAt ? RETEST_DRAFT_CONFLICT : undefined,
      );
    },
    saveAcceptanceRetestDraft(requirementId: string, draft: ReviewRetestDraft) {
      return commitFailure(requirementId,
        (stored, failure) => saveReviewRetestDraft(stored, failure, draft),
        RETEST_DRAFT_CONFLICT,
      );
    },
    saveAcceptanceRepair(requirementId: string, note: string) {
      return commitFailure(requirementId, (stored, failure) => saveReviewAcceptanceRepair(stored, failure, note));
    },
    saveAcceptanceRepairAndHandoff(requirementId: string, note: string) {
      if (!note.trim()) return false;
      return commitFailure(requirementId,
        (stored, failure) => setReviewAcceptanceRetestRequested(stored, failure, true, note),
        "验收记录已变更，请核对后重新交接复测。",
      );
    },
    setAcceptanceRetestRequested(requirementId: string, requested: boolean) {
      return commitFailure(requirementId,
        (stored, failure) => setReviewAcceptanceRetestRequested(stored, failure, requested),
        requested ? undefined : RETEST_DRAFT_CONFLICT,
      );
    },
    setAcceptanceRetestStepCompleted(requirementId: string, stepIndex: number, completed: boolean) {
      return commitFailure(requirementId,
        (stored, failure) => setReviewRetestStepCompleted(stored, failure, stepIndex, completed),
        "复测步骤状态已变更，请核对当前建议。",
      );
    },
    setAcceptanceCompleted(completed: boolean) {
      return commitAcceptance((stored) => setReviewAcceptanceCompleted(stored, completed));
    },
    exportBackup, importBackup, backupError: backupFeedback.error, backupNotice: backupFeedback.notice,
    compareVersions(baseIndex: number, targetIndex: number) {
      const base = run?.versions[baseIndex];
      const target = run?.versions[targetIndex];
      return base && target ? compareReviewVersions(base, target) : null;
    },
    unansweredBlockingCount, unappliedAnswerCount, canApprove,
    start, retryReview, submitRevision, saveQuestionAnswer, applyClarifications, approve, reset, selectTask,
    setModel(role: ReviewRole, model: ReviewModel) {
      setModels((previous) => ({ ...previous, [role]: model }));
    },
    setKey(provider: ReviewProvider, key: string) {
      setKeys((previous) => ({ ...previous, [provider]: key }));
    },
    toggleIssue(issueId: string) {
      if (!latest || run?.archived || busy.current) return;
      const ids = selectedIds.includes(issueId)
        ? selectedIds.filter((id) => id !== issueId)
        : [...selectedIds, issueId];
      setSelection({ version: latest, ids });
    },
    exportReview() {
      if (run) exportApprovedReview(run);
    },
    exportAcceptanceIssues() {
      if (run && !busy.current) exportReviewAcceptanceIssues(run);
    },
    exportVisibleAcceptanceIssues() {
      if (busy.current || !hasVisibleAcceptanceIssues) return;
      const visibleIds = new Set(visibleTasks.map(({ id }) => id));
      exportWorkspaceAcceptanceIssues(workspace.runs.filter(({ id }) => visibleIds.has(id)));
    },
    getVisibleAcceptanceBrief(): ReviewAcceptanceBriefPreview | null {
      return busy.current ? null : createWorkspaceAcceptanceBriefPreview(visibleCompletedRuns);
    },
    getAcceptanceSummaryBatchBrief(): ReviewAcceptanceBriefPreview | null {
      return busy.current ? null : createWorkspaceAcceptanceBriefPreview(batchBriefRuns);
    },
    downloadAcceptanceBrief(markdown: string) {
      if (!busy.current) downloadAcceptanceBriefMarkdown(markdown);
    },
    exportAcceptanceSummaryBatchDetails() {
      if (!busy.current) exportAcceptanceSummaryBatchReport(acceptanceSummaryBatchItems);
    },
    exportVisibleAcceptanceBrief() {
      if (!busy.current) exportWorkspaceAcceptanceBrief(visibleCompletedRuns);
    },
    exportRetestExecution() {
      if (busy.current || !visibleRetestQueue.length) return;
      exportWorkspaceRetestExecution(workspace.runs, retestQueueFilter);
    },
  };
}
