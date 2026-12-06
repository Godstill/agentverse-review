import { useRef } from "react";
import { Button } from "@/common/components/ui/button";
import { Input } from "@/common/components/ui/input";
import {
  REVIEW_TASK_ACCEPTANCE_LABELS, REVIEW_TASK_SUMMARY_FILTER_LABELS,
  type ReviewAcceptanceBriefPreview as AcceptanceBrief,
  type ReviewTaskAcceptanceFilter, type ReviewTaskSummary,
} from "../types";
import { ReviewAcceptanceBriefPreview } from "./review-acceptance-brief-preview";
import { ReviewAcceptanceSummaryBatchResults, type ReviewAcceptanceSummaryBatch } from "./review-acceptance-summary-batch-results";

interface Props {
  tasks: ReviewTaskSummary[];
  activeTaskId?: string;
  disabled: boolean;
  activeTaskCount: number;
  archivedTaskCount: number;
  showArchived: boolean;
  taskSearch: string;
  taskAcceptanceFilter: ReviewTaskAcceptanceFilter;
  hasVisibleAcceptanceIssues: boolean;
  hasVisibleCompletedAcceptance: boolean;
  onShowArchived: (archived: boolean) => void;
  onSearch: (search: string) => void;
  onAcceptanceFilter: (filter: ReviewTaskAcceptanceFilter) => void;
  onExportVisibleAcceptanceIssues: () => void;
  getVisibleAcceptanceBrief: () => AcceptanceBrief | null;
  onDownloadAcceptanceBrief: (markdown: string) => void;
  onExportVisibleAcceptanceBrief: () => void;
  onSelect: (id: string) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => Promise<void>;
  batchSelection?: {
    mode: "complete" | "summary";
    ids: readonly string[];
    availableCount: number;
    onToggle: (taskId: string) => void;
    onSetAll: (selected: boolean) => void;
    onSubmit: () => void;
    error?: string;
  };
  summaryBatch: ReviewAcceptanceSummaryBatch;
  summaryBatchStop?: { requested: boolean; onStop: () => void };
  backupError?: string;
  backupNotice?: string;
}

export function ReviewTaskList({
  tasks, activeTaskId, disabled, activeTaskCount, archivedTaskCount, showArchived, taskSearch, taskAcceptanceFilter,
  hasVisibleAcceptanceIssues, hasVisibleCompletedAcceptance, onShowArchived, onSearch, onAcceptanceFilter,
  onExportVisibleAcceptanceIssues, getVisibleAcceptanceBrief, onDownloadAcceptanceBrief, onExportVisibleAcceptanceBrief,
  onSelect, onExportBackup, onImportBackup, batchSelection, summaryBatch, summaryBatchStop, backupError, backupNotice,
}: Props) {
  const backupInput = useRef<HTMLInputElement>(null);
  const hasTasks = activeTaskCount + archivedTaskCount > 0;
  const selectedIds = new Set(batchSelection?.ids);
  const summaryMode = batchSelection?.mode === "summary";
  const filters = [
    { archived: false, label: "未归档", count: activeTaskCount },
    { archived: true, label: "已归档", count: archivedTaskCount },
  ];

  return (
    <section aria-labelledby="review-tasks-heading" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <h2 id="review-tasks-heading" className="text-lg font-semibold">需求任务</h2>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={disabled || !hasTasks} onClick={onExportBackup}>
          导出备份
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => backupInput.current?.click()}>
          导入备份
        </Button>
        <input
          ref={backupInput}
          type="file"
          accept=".json,application/json"
          aria-label="导入备份"
          disabled={disabled}
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void onImportBackup(file);
          }}
        />
      </div>
      <p className="text-sm leading-6 text-slate-600">导入只添加新任务，已有任务会保留。</p>
      {backupError && <p role="alert" className="break-words rounded-lg bg-red-50 p-3 text-sm text-red-800">{backupError}</p>}
      {backupNotice && <p role="status" className="break-words rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{backupNotice}</p>}
      <div role="group" aria-label="任务归档筛选" className="flex flex-wrap gap-2">
        {filters.map(({ archived, label, count }) => (
          <Button
            key={label}
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={showArchived === archived}
            className="aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50 aria-pressed:text-emerald-950"
            onClick={() => onShowArchived(archived)}
          >
            {label} <span>{count}</span>
          </Button>
        ))}
      </div>
      <label className="grid gap-1.5 text-sm font-medium text-slate-700">
        搜索任务标题
        <Input
          type="search"
          value={taskSearch}
          onChange={(event) => onSearch(event.target.value)}
          placeholder="输入关键词"
        />
      </label>
      <div className="grid gap-1.5 text-sm font-medium text-slate-700">
        <label htmlFor="review-task-acceptance-filter">验收进度</label>
        <select
          id="review-task-acceptance-filter"
          value={taskAcceptanceFilter}
          onChange={(event) => onAcceptanceFilter(event.currentTarget.value as ReviewTaskAcceptanceFilter)}
          className="h-9 rounded-md border border-input bg-transparent px-3 text-sm text-slate-800 shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <option value="all">全部状态</option>
          {Object.entries(REVIEW_TASK_ACCEPTANCE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
          <optgroup label="交付摘要">
            {Object.entries(REVIEW_TASK_SUMMARY_FILTER_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </optgroup>
        </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || !hasVisibleAcceptanceIssues}
          onClick={onExportVisibleAcceptanceIssues}
        >
          导出筛选问题清单
        </Button>
        <ReviewAcceptanceBriefPreview
          disabled={disabled || !hasVisibleCompletedAcceptance}
          getBrief={getVisibleAcceptanceBrief}
          onDownload={onDownloadAcceptanceBrief}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || !hasVisibleCompletedAcceptance}
          onClick={onExportVisibleAcceptanceBrief}
        >
          导出筛选交付简报
        </Button>
      </div>
      {batchSelection && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={disabled || selectedIds.size >= batchSelection.availableCount}
              onClick={() => batchSelection.onSetAll(true)}>
              全选当前筛选
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={disabled || !selectedIds.size}
              onClick={() => batchSelection.onSetAll(false)}>
              清空选择
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={disabled || !selectedIds.size} onClick={batchSelection.onSubmit}>
              {summaryMode ? "批量生成验收交付摘要" : "批量确认验收完成"}
            </Button>
            <span aria-live="polite" className="text-sm text-slate-600">已选 {selectedIds.size} 项</span>
          </div>
          {batchSelection.error && <p role="alert" className="text-sm text-red-700">{batchSelection.error}</p>}
        </div>
      )}
      <ReviewAcceptanceSummaryBatchResults
        batch={summaryBatch}
        disabled={disabled}
        activeTaskId={activeTaskId}
        onDownloadBrief={onDownloadAcceptanceBrief}
      />
      {summaryBatchStop && (
        <Button type="button" variant="outline" size="sm" aria-live="polite" disabled={summaryBatchStop.requested} onClick={summaryBatchStop.onStop}>
          {summaryBatchStop.requested ? "等待当前项结束" : "完成当前项后停止"}
        </Button>
      )}
      {!tasks.length && (
        <p className="text-sm text-slate-600">
          {taskSearch.trim() || taskAcceptanceFilter !== "all"
            ? "没有匹配的任务。"
            : showArchived ? "暂无已归档任务。" : "暂无未归档任务。"}
        </p>
      )}
      {tasks.length > 0 && <ul className="max-h-72 space-y-2 overflow-y-auto">
        {tasks.map((task) => {
          const selected = task.id === activeTaskId;
          const hasCheckbox = batchSelection && (!summaryMode || !task.hasAcceptanceSummary);
          return (
            <li key={task.id} className={batchSelection ? (hasCheckbox ? "flex items-center" : "pl-9") : undefined}>
              {hasCheckbox && (
                <label className="flex w-9 shrink-0 items-center justify-center self-stretch">
                  <input
                    type="checkbox"
                    aria-label={(summaryMode ? "选择生成验收摘要 " : "选择验收 ") + task.title}
                    className="size-4 accent-emerald-800"
                    checked={selectedIds.has(task.id)}
                    disabled={disabled}
                    onChange={() => batchSelection.onToggle(task.id)}
                  />
                </label>
              )}
              <button
                type="button"
                aria-label={"打开任务 " + task.title}
                aria-current={selected ? true : undefined}
                disabled={disabled}
                onClick={() => onSelect(task.id)}
                className={"w-full min-w-0 space-y-2 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 disabled:cursor-not-allowed disabled:opacity-60 " + (selected
                  ? "border-emerald-700 bg-emerald-50 text-emerald-950"
                  : "border-slate-200 bg-white text-slate-900 hover:bg-slate-50")}
              >
                <span className="block break-words text-sm font-semibold">{task.title}</span>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                  <span>{task.status}</span>
                  <span>{task.versionCount} 个版本</span>
                  {task.hasAcceptanceSummary && <span>已有交付摘要</span>}
                  {selected && <span className="font-medium text-emerald-800">当前任务</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>}
      {disabled && tasks.length > 0 && <p className="text-sm text-slate-600">处理期间暂不能切换任务。</p>}
    </section>
  );
}
