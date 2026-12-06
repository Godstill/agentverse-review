import { useId } from "react";
import { Button } from "@/common/components/ui/button";
import {
  REVIEW_ACCEPTANCE_STATUS_LABELS, REVIEW_RETEST_QUEUE_FILTER_LABELS,
  type ReviewAcceptanceQueueItem, type ReviewRetestQueueFilter,
} from "../types";

type QueueTarget = Pick<ReviewAcceptanceQueueItem, "taskId" | "requirementId">;

interface Props {
  kind: "repair" | "retest";
  items: ReviewAcceptanceQueueItem[];
  disabled: boolean;
  onSelect: (taskId: string, requirementId: string) => void;
  selection: {
    items: readonly QueueTarget[];
    onToggle: (taskId: string, requirementId: string) => void;
    onSubmit: () => void;
    error?: string;
  };
  progress?: { total: number; saved: number; skipped: number; failed: number };
  retestFilter?: {
    value: ReviewRetestQueueFilter;
    total: number;
    onChange: (value: ReviewRetestQueueFilter) => void;
    onExport: () => void;
  };
}

export function ReviewAcceptanceQueue({ kind, items, disabled, onSelect, selection, progress, retestFilter }: Props) {
  const queueId = useId();
  const filterId = `${queueId}-filter`;
  const total = retestFilter?.total ?? items.length;
  const hasRetestFeedback = kind === "retest" && (progress || selection.error);
  if (!total && !hasRetestFeedback) return null;
  const action = kind === "repair" ? "修复" : "复测";
  const draftMode = kind === "retest" && retestFilter?.value === "drafts";
  const submitLabel = kind === "repair" ? "批量交接复测" : draftMode ? "批量保存复测结果" : "批量生成复测建议";
  const selectedKeys = new Set(selection.items.map(({ taskId, requirementId }) => JSON.stringify([taskId, requirementId])));

  return (
    <details className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <summary className="cursor-pointer text-lg font-semibold text-slate-900">
        待{action}队列 <span className="ml-1 text-sm font-normal text-slate-600">{total} 项</span>
      </summary>
      <p className="mt-3 text-sm text-slate-600">包含所有未归档任务的待{action}条目。</p>
      <div className="mt-2 space-y-2">
        {retestFilter && total > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
            <label htmlFor={filterId}>复测进度筛选</label>
            <select
              id={filterId}
              value={retestFilter.value}
              disabled={disabled}
              onChange={(event) => retestFilter.onChange(event.currentTarget.value as ReviewRetestQueueFilter)}
              className="h-8 rounded-md border border-input bg-transparent px-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
            >
              {Object.entries(REVIEW_RETEST_QUEUE_FILTER_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={disabled || !selectedKeys.size} onClick={selection.onSubmit}>
            {submitLabel}
          </Button>
          <span aria-live="polite" className="text-sm text-slate-600">已选 {selectedKeys.size} 项</span>
          {kind === "retest" && retestFilter && (
            <Button type="button" variant="outline" size="sm" disabled={disabled || !items.length} onClick={retestFilter.onExport}>
              导出筛选复测单
            </Button>
          )}
        </div>
        {progress && (
          <p role="status" className="text-sm text-slate-600">
            已处理 {progress.saved + progress.skipped + progress.failed}/{progress.total} 项 · 已生成 {progress.saved} 项 · 已跳过 {progress.skipped} 项 · 失败 {progress.failed} 项
          </p>
        )}
        {selection.error && <p role="alert" className="text-sm text-red-700">{selection.error}</p>}
      </div>
      {retestFilter && total > 0 && !items.length && (
        <p role="status" className="mt-3 text-sm text-slate-600">没有匹配的复测条目。</p>
      )}
      <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto">
        {items.map((item, index) => {
          const key = JSON.stringify([item.taskId, item.requirementId]);
          const itemLabel = `${item.taskTitle} ${item.requirementId} ${item.requirementTitle}`;
          const stepProgress = kind === "retest" ? item.retestProgress : undefined;
          const draftStatus = kind === "retest" ? item.retestDraftStatus : undefined;
          const canSelect = draftMode ? draftStatus !== undefined : !stepProgress;
          const rowDescriptionId = stepProgress || draftStatus ? `${queueId}-${index}` : undefined;
          return (
            <li key={key} className={canSelect ? "flex items-center" : "flex items-center pl-10"}>
              {canSelect && (
                <label className="flex w-10 shrink-0 items-center justify-center self-stretch">
                  <input
                    type="checkbox"
                    aria-label={`选择${draftMode ? "复测草稿" : action} ${itemLabel}`}
                    aria-describedby={draftMode ? rowDescriptionId : undefined}
                    className="size-4 accent-emerald-800"
                    checked={selectedKeys.has(key)}
                    disabled={disabled}
                    onChange={() => selection.onToggle(item.taskId, item.requirementId)}
                  />
                </label>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => onSelect(item.taskId, item.requirementId)}
                aria-label={`${action} ${itemLabel}`}
                aria-describedby={rowDescriptionId}
                className="h-auto w-full min-w-0 flex-col items-start gap-1 whitespace-normal break-words py-2 text-left"
              >
                <span className="max-w-full font-semibold">
                  {item.taskTitle}
                  {rowDescriptionId && (
                    <span id={rowDescriptionId} className="ml-2 inline-flex flex-wrap gap-x-2 font-normal">
                      {stepProgress && (
                        <>
                          <span className="text-emerald-800">已有建议</span>
                          <span className="text-slate-600">已完成 {stepProgress.completed}/{stepProgress.total} 步</span>
                        </>
                      )}
                      {draftStatus && <span className="text-slate-700">复测草稿 · {REVIEW_ACCEPTANCE_STATUS_LABELS[draftStatus]}</span>}
                    </span>
                  )}
                </span>
                <span className="max-w-full text-slate-700">{item.requirementId} {item.requirementTitle}</span>
                {item.queuedAt && (
                  <time dateTime={item.queuedAt} className="text-slate-600">
                    {new Date(item.queuedAt).toLocaleString("zh-CN", { hour12: false })}
                  </time>
                )}
              </Button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
