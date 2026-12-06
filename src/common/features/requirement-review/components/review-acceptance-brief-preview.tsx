import { useRef, useState } from "react";
import { Button } from "@/common/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/common/components/ui/dialog";
import type { ReviewAcceptanceBriefPreview as AcceptanceBrief } from "../types";

interface Props {
  disabled: boolean;
  getBrief: () => AcceptanceBrief | null;
  onDownload: (markdown: string) => void;
  triggerLabel?: string;
}

export function ReviewAcceptanceBriefPreview({ disabled, getBrief, onDownload, triggerLabel = "预览筛选交付简报" }: Props) {
  const [preview, setPreview] = useState<{
    brief: AcceptanceBrief;
    selectedIds: ReadonlySet<string>;
    includeEvidence: boolean;
  } | null>(null);
  const [copying, setCopying] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<"copied" | "failed">();
  const previewRevision = useRef(0);
  const markdown = preview ? preview.brief.buildMarkdown(preview.selectedIds, preview.includeEvidence) : null;
  const tasks = preview?.brief.tasks ?? [];
  const allSelected = preview?.selectedIds.size === tasks.length;
  const titleCounts = new Map<string, number>();
  for (const { title } of tasks) titleCounts.set(title, (titleCounts.get(title) ?? 0) + 1);

  function updatePreview(next: typeof preview) {
    previewRevision.current += 1;
    setCopyFeedback(undefined);
    setPreview(next);
  }

  function changeOpen(open: boolean) {
    const brief = open ? getBrief() : null;
    updatePreview(brief ? { brief, selectedIds: new Set(brief.tasks.map(({ id }) => id)), includeEvidence: false } : null);
  }

  function toggleTask(id: string) {
    if (!preview) return;
    const selectedIds = new Set(preview.selectedIds);
    if (!selectedIds.delete(id)) selectedIds.add(id);
    updatePreview({ ...preview, selectedIds });
  }

  async function copyMarkdown() {
    if (disabled || copying || markdown === null) return;
    const revision = previewRevision.current;
    setCopying(true);
    setCopyFeedback(undefined);
    let result: "copied" | "failed";
    try {
      await navigator.clipboard.writeText(markdown);
      result = "copied";
    } catch {
      result = "failed";
    }
    setCopying(false);
    if (revision === previewRevision.current) setCopyFeedback(result);
  }

  return (
    <Dialog open={preview !== null} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={disabled}>
          {triggerLabel}
        </Button>
      </DialogTrigger>
      {preview && (
        <DialogContent className="max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-4xl grid-rows-[auto_minmax(0,1fr)_auto] rounded-xl">
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>交付简报预览</DialogTitle>
            <DialogDescription>勾选要交付的任务，复制或下载当前预览中的 Markdown。</DialogDescription>
          </DialogHeader>
          <div className="grid min-h-0 gap-3 overflow-auto sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
            <fieldset className="flex min-w-0 flex-col gap-2 rounded-lg border border-slate-200 p-3" disabled={disabled}>
              <legend className="px-1 text-sm font-medium text-slate-800">纳入简报的任务</legend>
              <div className="flex items-center justify-between gap-2">
                <span aria-live="polite" className="text-sm text-slate-600">已选 {preview.selectedIds.size}/{tasks.length} 项</span>
                <Button type="button" variant="outline" size="sm" onClick={() => {
                  const selectedIds = new Set(allSelected ? [] : tasks.map(({ id }) => id));
                  updatePreview({ ...preview, selectedIds });
                }}>
                  {allSelected ? "取消全选" : "全选"}
                </Button>
              </div>
              <div className="max-h-28 space-y-1 overflow-y-auto sm:max-h-64">
                {tasks.map(({ id, title }) => (
                  <label key={id} className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-50">
                    <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-emerald-800" checked={preview.selectedIds.has(id)} onChange={() => toggleTask(id)} />
                    <span className="min-w-0 break-words">
                      {title}
                      {(titleCounts.get(title) ?? 0) > 1 && <span className="block text-xs text-slate-600">任务编号 {id}</span>}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            {markdown === null ? (
              <p role="status" className="rounded-lg border border-slate-200 p-3 text-sm text-slate-600">请至少选择一项任务。</p>
            ) : (
              <pre
                role="region"
                aria-label="交付简报 Markdown"
                tabIndex={0}
                className="max-h-80 min-h-0 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm leading-6 text-slate-800 focus-visible:outline-2 focus-visible:outline-emerald-700"
              >{markdown}</pre>
            )}
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <label className="flex items-center gap-2 text-sm text-slate-800">
                <input
                  type="checkbox"
                  className="size-4 accent-emerald-800"
                  checked={preview.includeEvidence}
                  disabled={disabled}
                  onChange={(event) => updatePreview({ ...preview, includeEvidence: event.currentTarget.checked })}
                />
                附上验收证据链接
              </label>
              <p role="status" className={copyFeedback === "copied" ? "text-sm text-emerald-800" : copyFeedback === "failed" ? "text-sm text-red-700" : "sr-only"}>
                {copyFeedback === "copied" && "已复制 Markdown。"}
                {copyFeedback === "failed" && "复制失败，请手动选取预览原文。"}
              </p>
            </div>
            <DialogFooter className="grid grid-cols-2 gap-2 sm:flex sm:space-x-0">
              <DialogClose asChild>
                <Button type="button" variant="outline" size="sm" className="col-span-2">关闭预览</Button>
              </DialogClose>
              <Button type="button" variant="outline" size="sm" aria-busy={copying} disabled={disabled || copying || markdown === null} onClick={() => void copyMarkdown()}>
                复制 Markdown
              </Button>
              <Button type="button" size="sm" disabled={disabled || markdown === null} onClick={() => {
                if (markdown !== null) onDownload(markdown);
              }}>
                下载 Markdown
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
