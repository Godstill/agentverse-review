import { useRef, useState } from "react";
import { Button } from "@/common/components/ui/button";
import {
  REVIEW_ACCEPTANCE_SUMMARY_BATCH_STATUS_LABELS,
  type ReviewAcceptanceBriefPreview as AcceptanceBrief,
  type ReviewAcceptanceSummaryBatchItem,
} from "../types";
import { ReviewAcceptanceBriefPreview } from "./review-acceptance-brief-preview";

type BatchStatusFilter = "all" | ReviewAcceptanceSummaryBatchItem["status"];

export interface ReviewAcceptanceSummaryBatch {
  batchId: number;
  progress?: { total: number; saved: number; skipped: number; failed: number; unstarted?: number };
  items: readonly ReviewAcceptanceSummaryBatchItem[];
  openableTaskIds: ReadonlySet<string>;
  onOpenTask: (taskId: string, returnToBatch: () => void) => void;
  retryableCount: number;
  onRetryFailed: () => void;
  resumableCount: number;
  onContinueUnstarted: () => void;
  onExportDetails: () => void;
  getBatchBrief?: () => AcceptanceBrief | null;
  error?: string;
  onActivateSummaryScope?: () => void;
}

interface Props {
  batch: ReviewAcceptanceSummaryBatch;
  disabled: boolean;
  activeTaskId?: string;
  onDownloadBrief: (markdown: string) => void;
}

export function ReviewAcceptanceSummaryBatchResults({ batch, disabled, activeTaskId, onDownloadBrief }: Props) {
  const [batchStatusFilter, setBatchStatusFilter] = useState<{ batchId: number; status: BatchStatusFilter }>();
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const activeTaskButton = useRef<HTMLButtonElement>(null);
  const { batchId, progress, items, error, getBatchBrief, onActivateSummaryScope } = batch;
  if (!progress && !items.length && !error && !getBatchBrief) return null;

  const resultStatus = batchStatusFilter?.batchId === batchId ? batchStatusFilter.status : "all";
  const visibleItems = resultStatus === "all" ? items : items.filter(({ status }) => status === resultStatus);
  const hasFailedItems = items.some(({ status }) => status === "failed");
  const hasUnstartedItems = Boolean(progress?.unstarted);
  const hasPendingItems = hasFailedItems || items.some(({ status }) => status === "queued");
  const titleCounts = new Map<string, number>();
  for (const { title } of items) titleCounts.set(title, (titleCounts.get(title) ?? 0) + 1);

  function returnToBatch() {
    const details = detailsRef.current;
    if (!details) return;
    details.open = true;
    const button = activeTaskButton.current;
    const target = button && !button.disabled ? button : details.querySelector("summary");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "nearest" });
  }

  return (
    <section aria-label="最近摘要批次" className="space-y-2">
      {progress && (
        <p role="status" className="text-sm text-slate-600">
          已处理 {progress.saved + progress.skipped + progress.failed}/{progress.total} 项 · 已生成 {progress.saved} 项 · 已跳过 {progress.skipped} 项 · 失败 {progress.failed} 项
          {progress.unstarted ? ` · 已停止 · 未开始 ${progress.unstarted} 项` : ""}
        </p>
      )}
      {items.length > 0 && (
        <details ref={detailsRef} className="rounded-lg border border-slate-200 bg-slate-50">
          <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm font-medium text-slate-800 focus-visible:outline-2 focus-visible:outline-emerald-700">
            查看本批任务结果
          </summary>
          <div className="flex flex-wrap items-end justify-between gap-2 px-3 pb-2">
            <label className="grid gap-1 text-sm font-medium text-slate-800">
              本批任务状态
              <select
                value={resultStatus}
                onChange={(event) => setBatchStatusFilter({ batchId, status: event.currentTarget.value as BatchStatusFilter })}
                className="h-8 rounded-md border border-input bg-white px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="all">全部状态</option>
                {Object.entries(REVIEW_ACCEPTANCE_SUMMARY_BATCH_STATUS_LABELS).map(([status, label]) => (
                  <option key={status} value={status}>{label}</option>
                ))}
              </select>
            </label>
            <span className="text-sm text-slate-600" aria-live="polite">显示 {visibleItems.length}/{items.length} 项</span>
          </div>
          {!visibleItems.length && <p className="px-3 py-2 text-sm text-slate-600">当前状态没有匹配的任务。</p>}
          <ol aria-label="本批任务结果" className="max-h-52 divide-y divide-slate-200 overflow-y-auto px-3">
            {visibleItems.map(({ taskId, title, status }) => {
              const canOpen = batch.openableTaskIds.has(taskId);
              const hasDuplicateTitle = (titleCounts.get(title) ?? 0) > 1;
              return (
                <li key={taskId} className="flex items-start justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 break-words text-slate-800">
                    {canOpen ? (
                      <button
                        ref={activeTaskId === taskId ? activeTaskButton : undefined}
                        type="button"
                        aria-label={`打开本批任务 ${title}${hasDuplicateTitle ? " · 任务编号 " + taskId : ""}`}
                        aria-current={activeTaskId === taskId ? true : undefined}
                        disabled={disabled}
                        onClick={() => batch.onOpenTask(taskId, returnToBatch)}
                        className="max-w-full break-words rounded-sm text-left font-medium text-emerald-800 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:opacity-60"
                      >
                        {title}
                      </button>
                    ) : title}
                    {hasDuplicateTitle && <span className="block text-xs text-slate-600">任务编号 {taskId}</span>}
                    {!canOpen && <span className="block text-xs text-slate-600">任务已移除</span>}
                  </span>
                  <span className={status === "failed" ? "shrink-0 text-red-700" : "shrink-0 text-slate-600"}>
                    {REVIEW_ACCEPTANCE_SUMMARY_BATCH_STATUS_LABELS[status]}
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="flex flex-wrap gap-2 border-t border-slate-200 px-3 py-2">
            {onActivateSummaryScope ? (
              hasPendingItems && (
                <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onActivateSummaryScope}>
                  前往待生成摘要
                </Button>
              )
            ) : (
              <>
                {hasUnstartedItems && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={disabled || batch.resumableCount === 0}
                    onClick={batch.onContinueUnstarted}
                  >
                    继续本批未开始项（{batch.resumableCount}）
                  </Button>
                )}
                {hasFailedItems && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={disabled || batch.retryableCount === 0}
                    onClick={batch.onRetryFailed}
                  >
                    重试本批失败项（{batch.retryableCount}）
                  </Button>
                )}
              </>
            )}
            <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={batch.onExportDetails}>
              下载本批任务明细
            </Button>
          </div>
        </details>
      )}
      {getBatchBrief && (
        <ReviewAcceptanceBriefPreview
          disabled={disabled}
          getBrief={getBatchBrief}
          onDownload={onDownloadBrief}
          triggerLabel="预览本批交付简报"
        />
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </section>
  );
}
