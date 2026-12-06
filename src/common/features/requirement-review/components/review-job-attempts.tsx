import { useEffect, useId, useState } from "react";
import { Button } from "@/common/components/ui/button";
import { fetchInitialReviewJobAttempts } from "../services/initial-review-job-client";
import type { InitialReviewJobAttempt } from "../services/initial-review-job-contract";

const REQUEST_TIMEOUT_MS = 10000;
const STAGE_LABELS = {
  analyzing: "分析需求",
  "self-reviewing": "单次自审",
  reviewing: "独立评审",
};
const STATUS_LABELS = {
  running: "执行中",
  succeeded: "成功",
  failed: "失败",
  interrupted: "已中断",
};
const dateFormat = new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "medium" });
const numberFormat = new Intl.NumberFormat("zh-CN");

type LoadedAttempts = { jobId: string; refreshId: number } & (
  | { attempts: InitialReviewJobAttempt[]; error?: undefined }
  | { attempts?: undefined; error: string }
);

function metric(value: number | null | undefined, unit = "") {
  return value == null ? "未记录" : numberFormat.format(value) + unit;
}

export function ReviewJobAttempts({ jobId }: { jobId: string }) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [refreshId, setRefreshId] = useState(0);
  const [loaded, setLoaded] = useState<LoadedAttempts>();
  const current = loaded?.jobId === jobId && loaded.refreshId === refreshId ? loaded : undefined;

  useEffect(() => {
    if (!open) return;
    let disposed = false;
    const request = new AbortController();
    const timeout = setTimeout(() => {
      request.abort();
      setLoaded({ jobId, refreshId, error: "读取执行记录超时，请重试。" });
    }, REQUEST_TIMEOUT_MS);

    void fetchInitialReviewJobAttempts(jobId, request.signal).then(
      ({ attempts }) => {
        if (!disposed && !request.signal.aborted) setLoaded({ jobId, refreshId, attempts });
      },
      (error: unknown) => {
        if (disposed || request.signal.aborted) return;
        setLoaded({ jobId, refreshId, error: error instanceof Error ? error.message : "暂时无法读取后台执行记录。" });
      },
    ).finally(() => clearTimeout(timeout));

    return () => {
      disposed = true;
      clearTimeout(timeout);
      request.abort();
    };
  }, [jobId, open, refreshId]);

  function refresh() {
    setRefreshId((previous) => previous + 1);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="min-w-0 break-all text-xs text-slate-600">后端任务 ID <code>{jobId}</code></p>
        <Button type="button" variant="link" size="sm" className="h-auto px-0 text-emerald-800" aria-expanded={open} aria-controls={panelId} onClick={() => {
          if (!open) refresh();
          setOpen(!open);
        }}>
          {open ? "收起执行记录" : "查看执行记录"}
        </Button>
      </div>
      <div role="region" aria-label="后台评审执行记录" id={panelId} hidden={!open} className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
        {open && (
          <>
            <Button type="button" variant="outline" size="sm" disabled={!current} onClick={refresh}>刷新记录</Button>
            {!current && <p role="status">正在读取执行记录…</p>}
            {current?.error && <p role="alert" className="break-words text-red-800">{current.error}</p>}
            {current?.attempts?.length === 0 && <p>暂时没有执行记录。</p>}
            {!!current?.attempts?.length && (
              <ol className="space-y-2">
                {current.attempts.map(({ id, stage, status, startedAt, durationMs, usage, error }) => (
                  <li key={id} className="space-y-1 rounded-md border border-slate-200 bg-white p-2">
                    <p className="flex flex-wrap gap-x-2">
                      <span className="font-medium text-slate-900">{STAGE_LABELS[stage]}</span>
                      <span>{STATUS_LABELS[status]}</span>
                      <span className="text-xs text-slate-600">{dateFormat.format(startedAt)}</span>
                    </p>
                    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                      <div className="flex gap-1"><dt>耗时</dt><dd>{metric(durationMs, " 毫秒")}</dd></div>
                      <div className="flex gap-1"><dt>输入 Token</dt><dd>{metric(usage?.inputTokens)}</dd></div>
                      <div className="flex gap-1"><dt>输出 Token</dt><dd>{metric(usage?.outputTokens)}</dd></div>
                    </dl>
                    {error && <p className="break-words text-xs text-red-800">{error.message}</p>}
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </div>
    </div>
  );
}
