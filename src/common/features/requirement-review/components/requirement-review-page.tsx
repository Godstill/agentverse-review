import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ClipboardCheck, Download, FileText, Loader2, MessagesSquare, RotateCcw } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/common/components/ui/button";
import { Input } from "@/common/components/ui/input";
import { useRequirementReview } from "../hooks/use-requirement-review";
import type { InitialReviewMode } from "../types";
import { ReviewAcceptanceChecklist } from "./review-acceptance-checklist";
import { ReviewAcceptanceQueue } from "./review-acceptance-queue";
import { ReviewDraft } from "./review-draft";
import { ReviewJobAttempts } from "./review-job-attempts";
import { ReviewModelSettings } from "./review-model-settings";
import { ReviewRelaySettings } from "./review-relay-settings";
import { ReviewTaskList } from "./review-task-list";
import { ReviewVersionComparison } from "./review-version-comparison";
import { useAgentRelayStore } from "@/core/stores/agent-relay.store";

const SAMPLE_TITLE = "图书馆座位预约";
const SAMPLE_BRIEF = "为学校图书馆增加座位预约。学生可以选择日期、时段和座位。一个学生同一时段只保留一个预约，同一座位不能超卖。图书馆管理员需要查看预约列表。请给出可实现的规则和可验证的验收条件。";
const STEP_LABELS = {
  "submitting-initial-review-job": "正在提交后台评审任务",
  "waiting-initial-review-job": "正在等待后台评审结果",
  "cancelling-initial-review-job": "正在停止后台评审",
  analyzing: "分析 Agent 正在整理初稿",
  "self-reviewing": "分析 Agent 正在起草并自审",
  revising: "分析 Agent 正在修改所选条目",
  clarifying: "分析 Agent 正在应用澄清答复",
  reviewing: "评审 Agent 正在审查草稿",
  "generating-cases": "验收用例 Agent 正在生成用例",
  "generating-retest-advice": "复测建议 Agent 正在生成建议",
  "generating-retest-advice-batch": "复测建议 Agent 正在批量生成",
  "generating-acceptance-summary": "验收交付摘要 Agent 正在生成摘要",
  "generating-acceptance-summary-batch": "验收交付摘要 Agent 正在批量生成",
  importing: "正在读取任务备份",
};

export function RequirementReviewPage() {
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [initialReviewMode, setInitialReviewMode] = useState<InitialReviewMode>("independent");
  const [viewIndex, setViewIndex] = useState<number>();
  const [comparison, setComparison] = useState<{ runId: string; targetIndex: number; baseIndex?: number }>();
  const [acceptanceTarget, setAcceptanceTarget] = useState<{ taskId: string; requirementId: string }>();
  const [batchTaskSource, setBatchTaskSource] = useState<{ batchId: number; taskId: string; returnToBatch: () => void }>();
  const currentTaskHeading = useRef<HTMLHeadingElement>(null);
  const review = useRequirementReview();
  const relayEnabled = useAgentRelayStore((state) => Boolean(state.settings));
  const { run, latest, step } = review;
  const activeBatchTaskSource = batchTaskSource && batchTaskSource.taskId === run?.id &&
    batchTaskSource.batchId === review.acceptanceSummaryBatchId && review.openableAcceptanceSummaryBatchTaskIds.has(run.id)
    ? batchTaskSource : undefined;
  useEffect(() => {
    if (!activeBatchTaskSource) return;
    currentTaskHeading.current?.focus({ preventScroll: true });
    currentTaskHeading.current?.scrollIntoView?.({ block: "nearest" });
  }, [activeBatchTaskSource]);
  const busy = step !== null;
  const retestDraftMode = review.retestQueueFilter === "drafts";
  const archived = Boolean(run?.archived);
  const selfReviewFirstVersion = run?.initialReviewMode === "self-review";
  const latestIndex = (run?.versions.length ?? 0) - 1;
  const index = viewIndex !== undefined && viewIndex <= latestIndex ? viewIndex : latestIndex;
  const version = run?.versions[index];
  const viewingLatest = index === latestIndex;
  const editable = viewingLatest && !archived && !run?.approvedAt;
  const showComparison = Boolean(run && comparison?.runId === run.id && comparison.targetIndex === index);
  const baseIndex = (showComparison ? comparison?.baseIndex : undefined) ?? index - 1;
  const diff = showComparison && index > 0 ? review.compareVersions(baseIndex, index) : null;
  const revising = step === "revising" || step === "clarifying";
  const initialSelfReview = selfReviewFirstVersion && latestIndex < 1 && !revising;
  const progress = [
    ...(initialSelfReview ? [
      { name: "单次自审", complete: Boolean(latest?.review), active: step === "self-reviewing" },
    ] : [
      { name: "分析需求", complete: Boolean(latest) || step === "reviewing", active: step === "analyzing" || revising },
      { name: "独立评审", complete: Boolean(latest?.review), active: step === "reviewing" },
    ]),
    { name: "人工确认", complete: Boolean(run?.approvedAt), active: !busy && Boolean(latest?.review) && !archived && !run?.approvedAt },
  ];

  function openTask(taskId: string, requirementId?: string, returnToBatch?: () => void) {
    if (!review.selectTask(taskId, { preserveTaskScope: Boolean(returnToBatch) })) return;
    setTitle("");
    setBrief("");
    setInitialReviewMode("independent");
    setViewIndex(undefined);
    setComparison(undefined);
    setAcceptanceTarget(requirementId === undefined ? undefined : { taskId, requirementId });
    setBatchTaskSource(returnToBatch ? { batchId: review.acceptanceSummaryBatchId, taskId, returnToBatch } : undefined);
  }

  return (
    <div className="min-h-dvh bg-[#f3f5ef] text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-emerald-900 text-white">
              <ClipboardCheck className="size-5" aria-hidden="true" />
            </span>
            <h1 className="text-lg font-semibold tracking-tight">需求评审台</h1>
          </div>
          {busy ? (
            <Button variant="outline" disabled><MessagesSquare aria-hidden="true" />专家讨论</Button>
          ) : (
            <Button variant="outline" asChild><Link to="/chat"><MessagesSquare aria-hidden="true" />专家讨论</Link></Button>
          )}
        </div>
      </header>

      <main className="mx-auto grid max-w-[1320px] gap-5 px-4 py-5 sm:px-8 sm:py-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]">
        <section aria-label="评审任务与协作进度" className="min-w-0 space-y-4">
          <ReviewTaskList
            tasks={review.visibleTasks}
            activeTaskId={run?.id}
            disabled={busy}
            activeTaskCount={review.activeTaskCount}
            archivedTaskCount={review.archivedTaskCount}
            showArchived={review.showArchived}
            taskSearch={review.taskSearch}
            taskAcceptanceFilter={review.taskAcceptanceFilter}
            hasVisibleAcceptanceIssues={review.hasVisibleAcceptanceIssues}
            hasVisibleCompletedAcceptance={review.hasVisibleCompletedAcceptance}
            onShowArchived={review.setShowArchived}
            onSearch={review.setTaskSearch}
            onAcceptanceFilter={review.setTaskAcceptanceFilter}
            onExportVisibleAcceptanceIssues={review.exportVisibleAcceptanceIssues}
            getVisibleAcceptanceBrief={review.getVisibleAcceptanceBrief}
            onDownloadAcceptanceBrief={review.downloadAcceptanceBrief}
            onExportVisibleAcceptanceBrief={review.exportVisibleAcceptanceBrief}
            onExportBackup={review.exportBackup}
            onImportBackup={review.importBackup}
            batchSelection={review.canBatchCompleteAcceptance ? {
              mode: "complete",
              ids: review.selectedAcceptanceCompletionIds,
              availableCount: review.visibleAcceptanceCompletionCount,
              onToggle: review.toggleAcceptanceCompletion,
              onSetAll: review.setVisibleAcceptanceCompletionSelection,
              onSubmit: review.completeSelectedAcceptances,
              error: review.acceptanceCompletionError,
            } : review.canBatchGenerateAcceptanceSummaries ? {
              mode: "summary",
              ids: review.selectedAcceptanceSummaryIds,
              availableCount: review.visibleAcceptanceSummaryCount,
              onToggle: review.toggleAcceptanceSummary,
              onSetAll: review.setVisibleAcceptanceSummarySelection,
              onSubmit: review.generateSelectedAcceptanceSummaries,
            } : undefined}
            summaryBatch={{
              batchId: review.acceptanceSummaryBatchId,
              progress: review.acceptanceSummaryBatchProgress,
              items: review.acceptanceSummaryBatchItems,
              openableTaskIds: review.openableAcceptanceSummaryBatchTaskIds,
              onOpenTask: (taskId, returnToBatch) => openTask(taskId, undefined, returnToBatch),
              retryableCount: review.retryableAcceptanceSummaryBatchCount,
              onRetryFailed: review.retryFailedAcceptanceSummaries,
              resumableCount: review.resumableAcceptanceSummaryBatchCount,
              onContinueUnstarted: review.continueUnstartedAcceptanceSummaries,
              onExportDetails: review.exportAcceptanceSummaryBatchDetails,
              getBatchBrief: review.hasAcceptanceSummaryBatchBrief ? review.getAcceptanceSummaryBatchBrief : undefined,
              error: review.acceptanceSummaryBatchError,
              onActivateSummaryScope: review.canBatchGenerateAcceptanceSummaries ? undefined : () => {
                review.setShowArchived(false);
                review.setTaskAcceptanceFilter("summary-missing");
              },
            }}
            summaryBatchStop={review.canStopAcceptanceSummaryBatch ? {
              requested: review.acceptanceSummaryStopRequested,
              onStop: review.stopAcceptanceSummaryBatch,
            } : undefined}
            backupError={review.backupError}
            backupNotice={review.backupNotice}
            onSelect={openTask}
          />
          <ReviewAcceptanceQueue
            kind="repair"
            items={review.repairQueue}
            disabled={busy}
            onSelect={openTask}
            selection={{
              items: review.selectedRepairItems,
              onToggle: review.toggleRepairSelection,
              onSubmit: review.handoffSelectedRepairs,
              error: review.repairHandoffError,
            }}
          />
          <ReviewAcceptanceQueue
            kind="retest"
            items={review.retestQueue}
            disabled={busy}
            onSelect={openTask}
            selection={retestDraftMode ? {
              items: review.selectedRetestDraftItems,
              onToggle: review.toggleRetestDraftSelection,
              onSubmit: review.saveSelectedRetestDrafts,
              error: review.retestDraftBatchError,
            } : {
              items: review.selectedRetestItems,
              onToggle: review.toggleRetestSelection,
              onSubmit: review.generateSelectedRetestAdvice,
              error: review.retestBatchError,
            }}
            progress={retestDraftMode ? undefined : review.retestBatchProgress}
            retestFilter={{
              value: review.retestQueueFilter,
              total: review.retestQueueTotal,
              onChange: review.setRetestQueueFilter,
              onExport: review.exportRetestExecution,
            }}
          />
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-semibold">{run ? "当前需求" : "新建需求评审"}</h2>
              {run && (
                <div className="flex flex-wrap gap-2">
                  {activeBatchTaskSource && (
                    <Button type="button" variant="outline" size="sm" onClick={activeBatchTaskSource.returnToBatch}>
                      <ArrowLeft aria-hidden="true" /> 返回本批任务结果
                    </Button>
                  )}
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => review.setTaskArchived(!archived)}>
                    {archived ? "恢复任务" : "归档任务"}
                  </Button>
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => {
                    if (review.reset()) {
                      setTitle("");
                      setBrief("");
                      setInitialReviewMode("independent");
                      setViewIndex(undefined);
                      setComparison(undefined);
                      setAcceptanceTarget(undefined);
                      setBatchTaskSource(undefined);
                    }
                  }}>新建需求</Button>
                </div>
              )}
              {!run && (
                <Button variant="link" className="px-0 text-emerald-800" onClick={() => {
                  setTitle(SAMPLE_TITLE);
                  setBrief(SAMPLE_BRIEF);
                }}>填入示例</Button>
              )}
            </div>
            {run ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h3 ref={currentTaskHeading} tabIndex={-1} className="min-w-0 break-words rounded-sm font-semibold focus-visible:outline-2 focus-visible:outline-emerald-700">{run.title}</h3>
                  {archived && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">已归档</span>}
                  {selfReviewFirstVersion && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">首轮单次自审</span>}
                </div>
                {run.initialReviewJobId && (
                  <ReviewJobAttempts key={run.initialReviewJobId} jobId={run.initialReviewJobId} />
                )}
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">{run.brief}</p>
              </div>
            ) : (
              <form id="review-intake" className="space-y-3" onSubmit={(event) => {
                event.preventDefault();
                setViewIndex(undefined);
                review.start(title, brief, initialReviewMode);
              }}>
                <label className="grid gap-1.5 text-sm font-medium text-slate-700">
                  需求标题
                  <Input required value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例如：图书馆座位预约" />
                </label>
                <label className="grid gap-1.5 text-sm font-medium text-slate-700">
                  原始需求
                  <textarea
                    required
                    rows={5}
                    className="w-full resize-y rounded-md border border-input px-3 py-2 text-sm leading-6 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    value={brief}
                    onChange={(event) => setBrief(event.target.value)}
                    placeholder="写下要实现的功能、适用对象和已知约束"
                  />
                </label>
                <div className="grid gap-1.5 text-sm text-slate-700">
                  <label htmlFor="initial-review-mode" className="font-medium">首轮评审方式</label>
                  <select
                    id="initial-review-mode"
                    aria-describedby="initial-review-mode-help"
                    value={initialReviewMode}
                    onChange={(event) => setInitialReviewMode(event.currentTarget.value as InitialReviewMode)}
                    className="h-9 rounded-md border border-input bg-transparent px-3 shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <option value="independent">独立评审</option>
                    <option value="self-review">单次自审</option>
                  </select>
                  <p id="initial-review-mode-help" className="text-xs leading-5 text-slate-600">
                    {initialReviewMode === "self-review" ? "分析 Agent 在一次调用中起草并自审。修改后的版本由评审 Agent 复评。" : "分析 Agent 起草后，由评审 Agent 审查，分别调用一次。"}
                  </p>
                </div>
              </form>
            )}
            {!run && (
              <Button type="submit" form="review-intake" disabled={busy} className="bg-emerald-900 text-white hover:bg-emerald-800">
                开始评审 <ArrowRight aria-hidden="true" />
              </Button>
            )}
            {(review.canCancelInitialReview || step === "cancelling-initial-review-job") && (
              <Button type="button" variant="outline" disabled={step === "cancelling-initial-review-job"} onClick={review.cancelInitialReview}>
                停止后台评审
              </Button>
            )}
            {run && !latest && !busy && !archived && !review.initialReviewCancelled && (
              <Button onClick={review.retryInitialReviewQuery ?? (() => review.start(run.title, run.brief))}>
                <RotateCcw aria-hidden="true" /> {review.retryInitialReviewQuery ? "重新查询后台任务"
                  : run.initialReviewJobId ? "重试后台评审" : run.initialReviewSubmissionKey ? "重试提交后台任务"
                    : selfReviewFirstVersion ? "重试单次自审" : "重试分析"}
              </Button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white px-4 py-4">
            <h2 className="mb-3 font-semibold">协作进度</h2>
            <ol className="flex flex-wrap gap-x-4 gap-y-2 text-sm" aria-live="polite">
              {progress.map((item) => (
                <li key={item.name} className="flex items-center gap-1.5">
                  {item.complete && !item.active
                    ? <Check className="size-4 text-emerald-700" aria-hidden="true" />
                    : <span className={item.active ? "size-2 rounded-full bg-emerald-600" : "size-2 rounded-full bg-slate-300"} />}
                  <span className={item.complete || item.active ? "font-medium text-slate-800" : "text-slate-500"}>
                    {item.name}{item.active ? (busy ? " · 进行中" : " · 等待处理") : item.complete ? " · 已完成" : ""}
                  </span>
                </li>
              ))}
            </ol>
            {step && <p role="status" className="mt-3 flex items-center gap-2 text-sm text-emerald-800">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              {STEP_LABELS[step]}
            </p>}
            {review.initialReviewCancelled && <p role="status" className="mt-3 text-sm text-slate-600">
              后台评审已停止。可以新建需求再次提交。
            </p>}
            {review.error && <p role="alert" className="mt-3 break-words rounded-lg bg-red-50 p-3 text-sm text-red-800">{review.error}</p>}
          </div>

          <ReviewRelaySettings disabled={busy} />
          {!relayEnabled && (
            <ReviewModelSettings
              models={review.models}
              keys={review.keys}
              disabled={busy || Boolean(run?.approvedAt)}
              onModelChange={review.setModel}
              onKeyChange={review.setKey}
            />
          )}
        </section>

        <section aria-labelledby="deliverable-title" className="flex min-w-0 flex-col self-start rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
            <div>
              <h2 id="deliverable-title" className="text-lg font-semibold">评审交付物</h2>
              {run?.approvedAt && <p className="mt-1 text-sm font-medium text-emerald-800">已确认 v{latestIndex + 1}</p>}
            </div>
            {run && latest && (
              <label className="flex items-center gap-2 text-sm text-slate-600">
                草稿版本
                <select
                  value={index}
                  onChange={(event) => {
                    setViewIndex(Number(event.target.value));
                    setComparison(undefined);
                    setAcceptanceTarget(undefined);
                  }}
                  className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-slate-800"
                >
                  {run.versions.map((_, versionIndex) => (
                    <option key={versionIndex} value={versionIndex}>v{versionIndex + 1}{versionIndex === latestIndex ? " · 最新" : ""}</option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {version ? (
            <div className="space-y-5 p-4 sm:p-6">
              {run && index > 0 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-expanded={showComparison}
                      onClick={() => setComparison(showComparison ? undefined : { runId: run.id, targetIndex: index })}
                    >
                      {showComparison ? "收起版本对比" : "对比版本"}
                    </Button>
                    {showComparison && (
                      <label className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                        对比基准
                        <select
                          value={baseIndex}
                          onChange={(event) => setComparison({ runId: run.id, targetIndex: index, baseIndex: Number(event.target.value) })}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-slate-800"
                        >
                          {run.versions.slice(0, index).map((_, versionIndex) => (
                            <option key={versionIndex} value={versionIndex}>v{versionIndex + 1}</option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                  {diff && <ReviewVersionComparison diff={diff} baseVersion={baseIndex + 1} targetVersion={index + 1} />}
                </div>
              )}
              <ReviewDraft
                key={run?.id}
                version={version}
                selfReview={selfReviewFirstVersion && index === 0}
                selectedIds={review.selectedIds}
                editable={editable}
                busy={busy}
                unansweredBlockingCount={review.unansweredBlockingCount}
                unappliedAnswerCount={review.unappliedAnswerCount}
                onToggleIssue={review.toggleIssue}
                onSaveQuestionAnswer={review.saveQuestionAnswer}
                onApplyClarifications={() => {
                  setViewIndex(undefined);
                  review.applyClarifications();
                }}
              />
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4">
                {run?.approvedAt ? (
                  <Button onClick={review.exportReview} className="bg-emerald-900 text-white hover:bg-emerald-800">
                    <Download aria-hidden="true" /> 导出已确认版本
                  </Button>
                ) : editable && (latest?.review ? (
                  <>
                    <Button variant="outline" disabled={busy || !review.selectedIds.length || review.unappliedAnswerCount > 0} onClick={() => {
                      setViewIndex(undefined);
                      review.submitRevision();
                    }}>退回修改{review.selectedIds.length ? "（" + review.selectedIds.length + " 条）" : ""}</Button>
                    <Button disabled={busy || !review.canApprove} onClick={review.approve} className="bg-emerald-900 text-white hover:bg-emerald-800">
                      <Check aria-hidden="true" /> 确认交付
                    </Button>
                    {review.blockingCount > 0 && <p className="basis-full text-sm text-amber-900">处理阻塞意见后即可确认。</p>}
                    {review.unansweredBlockingCount > 0 && <p className="basis-full text-sm text-amber-900">还有 {review.unansweredBlockingCount} 个关键问题待回答，解决后才能确认。</p>}
                    {review.unappliedAnswerCount > 0 && <p className="basis-full text-sm text-amber-900">请先应用已保存的答复并重新评审，再继续返修或确认。</p>}
                  </>
                ) : (
                  <Button variant="outline" disabled={busy || review.unappliedAnswerCount > 0} onClick={review.retryReview}>
                    <RotateCcw aria-hidden="true" /> 重试评审
                  </Button>
                ))}
              </div>
              {run?.approvedAt && viewingLatest && review.acceptanceItems.length > 0 && (
                <ReviewAcceptanceChecklist
                  key={"acceptance-" + run.id}
                  items={review.acceptanceItems}
                  focusRequest={acceptanceTarget?.taskId === run.id ? acceptanceTarget : undefined}
                  counts={review.acceptanceCounts}
                  plan={run.acceptancePlan}
                  summary={run.acceptanceSummary}
                  completedAt={run.acceptanceCompletedAt}
                  canComplete={review.canCompleteAcceptance}
                  canGenerateSummary={review.canGenerateAcceptanceSummary}
                  readOnly={archived}
                  busy={busy}
                  onSetCompleted={review.setAcceptanceCompleted}
                  onGenerate={review.generateAcceptancePlan}
                  onGenerateSummary={review.generateAcceptanceSummary}
                  onExportIssues={review.exportAcceptanceIssues}
                  onSave={review.saveAcceptance}
                  onSaveRetestDraft={review.saveAcceptanceRetestDraft}
                  onSaveRepair={review.saveAcceptanceRepair}
                  onSaveRepairAndHandoff={review.saveAcceptanceRepairAndHandoff}
                  onSetRetestRequested={review.setAcceptanceRetestRequested}
                  onGenerateRetestAdvice={review.generateAcceptanceRetestAdvice}
                  onSetRetestStepCompleted={review.setAcceptanceRetestStepCompleted}
                />
              )}
            </div>
          ) : (
            <div className="grid min-h-72 place-items-center px-6 py-10 text-center">
              <div className="max-w-sm space-y-2">
                <FileText className="mx-auto size-8 text-emerald-700" aria-hidden="true" />
                <p className="font-medium text-slate-800">
                  {step === "importing" ? "正在导入任务备份" : busy ? "正在生成需求草稿" : archived ? "此任务尚未生成草稿" : "提交一条需求开始评审"}
                </p>
                <p className="text-sm leading-6 text-slate-500">草稿、逐条评审意见和版本记录将显示在这里。</p>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
