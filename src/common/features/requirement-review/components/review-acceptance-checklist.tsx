import { useEffect, useId, useRef, useState, type Ref } from "react";
import { Button } from "@/common/components/ui/button";
import { Input } from "@/common/components/ui/input";
import { Textarea } from "@/common/components/ui/textarea";
import {
  getReviewModelLabel,
  REVIEW_ACCEPTANCE_STATUS_LABELS,
  REVIEW_TASK_ACCEPTANCE_LABELS,
  type ReviewAcceptanceCase,
  type ReviewAcceptanceItem,
  type ReviewAcceptancePlan,
  type ReviewAcceptanceStatus,
  type ReviewAcceptanceSummary,
  type ReviewRetestAdvice,
  type ReviewRetestDraft,
} from "../types";

interface Props {
  items: ReviewAcceptanceItem[];
  counts: Record<ReviewAcceptanceStatus, number>;
  plan?: ReviewAcceptancePlan;
  summary?: ReviewAcceptanceSummary;
  completedAt?: string;
  canComplete: boolean;
  canGenerateSummary: boolean;
  readOnly: boolean;
  busy: boolean;
  focusRequest?: { requirementId: string };
  onSetCompleted: (completed: boolean) => boolean;
  onGenerate: () => void;
  onGenerateSummary: () => void;
  onExportIssues: () => void;
  onSave: (requirementId: string, status: ReviewAcceptanceStatus, note: string, evidenceUrl?: string) => boolean;
  onSaveRetestDraft: (requirementId: string, draft: ReviewRetestDraft) => boolean;
  onSaveRepair: (requirementId: string, note: string) => boolean;
  onSaveRepairAndHandoff: (requirementId: string, note: string) => boolean;
  onSetRetestRequested: (requirementId: string, requested: boolean) => boolean;
  onGenerateRetestAdvice: (requirementId: string) => void;
  onSetRetestStepCompleted: (requirementId: string, stepIndex: number, completed: boolean) => boolean;
}

const statuses: ReviewAcceptanceStatus[] = ["pending", "passed", "failed"];
const statusStyles: Record<ReviewAcceptanceStatus, string> = {
  pending: "bg-slate-100 text-slate-700",
  passed: "bg-emerald-100 text-emerald-900",
  failed: "bg-red-100 text-red-900",
};

function AcceptanceTime({ recordedAt }: { recordedAt: string }) {
  return <time dateTime={recordedAt}>{new Date(recordedAt).toLocaleString("zh-CN", { hour12: false })}</time>;
}

function RetestHandoffTime({ requestedAt }: { requestedAt: string }) {
  return <p className="text-xs text-slate-600">复测交接于 <AcceptanceTime recordedAt={requestedAt} /></p>;
}

function AcceptanceEvidenceLink({ url }: { url: string }) {
  return (
    <p className="text-sm leading-6 text-slate-700">
      <span className="mr-2 font-medium text-slate-900">证据链接</span>
      <a href={url} target="_blank" rel="noopener noreferrer" className="break-all text-emerald-800 underline underline-offset-2">
        {url}
      </a>
    </p>
  );
}

function RetestAdviceDetails({ advice, label, requirementId, completedSteps = [], onToggleStep }: {
  advice: ReviewRetestAdvice;
  label: string;
  requirementId: string;
  completedSteps?: readonly number[];
  onToggleStep?: (stepIndex: number, completed: boolean) => void;
}) {
  const stepId = useId();
  return (
    <section aria-label={label} className="space-y-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
      <h5 className="font-medium text-slate-900">复测建议</h5>
      <p aria-live="polite" className="text-xs text-slate-600">已完成 {completedSteps.length}/{advice.steps.length} 步</p>
      <ol className="list-decimal space-y-1 pl-5">
        {advice.steps.map((step, index) => (
          <li key={index}>
            <label className="inline-flex min-w-0 items-start gap-2">
              <input
                type="checkbox"
                aria-label={`完成第 ${index + 1} 步 ${requirementId}`}
                aria-describedby={`${stepId}-${index}`}
                className="mt-1 size-4 shrink-0 accent-emerald-800"
                checked={completedSteps.includes(index)}
                disabled={!onToggleStep}
                onChange={(event) => onToggleStep?.(index, event.currentTarget.checked)}
              />
              <span id={`${stepId}-${index}`} className="min-w-0 whitespace-pre-wrap break-words">{step}</span>
            </label>
          </li>
        ))}
      </ol>
      <p className="whitespace-pre-wrap break-words">
        <span className="mr-2 font-medium text-slate-900">预期结果</span>{advice.expected}
      </p>
      <p className="break-words text-xs text-slate-600">
        生成模型 {getReviewModelLabel(advice.model)} · {advice.model.model}
      </p>
    </section>
  );
}

function AcceptanceRepairForm({ item, busy, onSaveRepair, onSaveAndHandoff }: Pick<Props, "busy" | "onSaveRepair"> & {
  item: ReviewAcceptanceItem;
  onSaveAndHandoff?: (note: string) => void;
}) {
  const [note, setNote] = useState(item.repairNote ?? "");
  const trimmed = note.trim();
  const changed = trimmed !== (item.repairNote ?? "");

  return (
    <form className="space-y-2 border-t border-slate-200 pt-3" onSubmit={(event) => {
      event.preventDefault();
      if (changed && !busy) onSaveRepair(item.requirementId, trimmed);
    }}>
      <label className="grid gap-1.5 text-sm text-slate-700">
        修复说明（可选）
        <Textarea
          aria-label={"修复说明 " + item.requirementId}
          className="min-h-0 resize-y bg-white"
          rows={2}
          value={note}
          disabled={busy}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="outline" size="sm" disabled={busy || !changed} aria-label={`保存 ${item.requirementId} 修复说明`}>
          保存修复说明
        </Button>
        {onSaveAndHandoff && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || !changed || !trimmed}
            onClick={() => onSaveAndHandoff(trimmed)}
            aria-label={`保存说明并交接 ${item.requirementId} 复测`}
          >
            保存说明并交接复测
          </Button>
        )}
      </div>
    </form>
  );
}

function AcceptanceRow({
  item, testCase, hidden, readOnly, busy, rowRef,
  onSave, onSaveRetestDraft, onSaveRepair, onSaveRepairAndHandoff, onSetRetestRequested, onGenerateRetestAdvice, onSetRetestStepCompleted,
}: Pick<Props,
  "readOnly" | "busy" | "onSave" | "onSaveRetestDraft" | "onSaveRepair" | "onSaveRepairAndHandoff" | "onSetRetestRequested" |
  "onGenerateRetestAdvice" | "onSetRetestStepCompleted"
> & {
  item: ReviewAcceptanceItem;
  testCase?: ReviewAcceptanceCase;
  hidden: boolean;
  rowRef?: Ref<HTMLLIElement>;
}) {
  const suffix = ` ${item.requirementId}`;
  const retestRequestedAt = item.status === "failed" ? item.retestRequestedAt : undefined;
  const savedDraft = retestRequestedAt ? item.retestDraft : undefined;
  const savedDraftKey = savedDraft
    ? JSON.stringify([retestRequestedAt, savedDraft.status, savedDraft.note, savedDraft.evidenceUrl])
    : undefined;
  const initialStatus = savedDraft?.status ?? item.status;
  const initialNote = savedDraft?.note ?? item.note;
  const [form, setForm] = useState({ savedDraftKey, status: initialStatus, note: initialNote });
  const [evidenceDraft, setEvidenceDraft] = useState<{ savedUrl: string; handoffAt?: string; value: string }>();
  if (form.savedDraftKey !== savedDraftKey) {
    setForm({ savedDraftKey, status: initialStatus, note: initialNote });
    setEvidenceDraft(undefined);
  }
  const { status, note } = form;
  const savedUrl = item.evidenceUrl ?? "";
  const initialEvidence = retestRequestedAt ? savedDraft?.evidenceUrl ?? "" : savedUrl;
  const evidenceUrl = evidenceDraft?.savedUrl === savedUrl && evidenceDraft.handoffAt === retestRequestedAt
    ? evidenceDraft.value : initialEvidence;
  const submittedEvidence = status === "pending" ? undefined : evidenceUrl.trim() || undefined;
  const evidenceChanged = status !== "pending" && (submittedEvidence ?? "") !== initialEvidence;
  const canSave = status !== item.status || note.trim() !== item.note || evidenceChanged || Boolean(retestRequestedAt);
  const draftChanged = status !== initialStatus || note.trim() !== initialNote.trim() ||
    (submittedEvidence ?? "") !== initialEvidence;
  const resultLabel = retestRequestedAt ? "复测结果" : "验收记录";
  const adviceAction = item.retestAdvice ? "重新生成" : "生成";

  return (
    <li
      ref={rowRef}
      tabIndex={rowRef ? -1 : undefined}
      hidden={hidden}
      className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 sm:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="min-w-0 break-words text-sm font-semibold text-slate-900">
          <span className="mr-2 font-mono text-xs text-slate-600">{item.requirementId}</span>
          {item.title}
        </h4>
        <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${statusStyles[item.status]}`}>
          {REVIEW_ACCEPTANCE_STATUS_LABELS[item.status]}
        </span>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{item.criterion}</p>
      {testCase && (
        <section aria-label={"验收用例" + suffix} className="space-y-2 rounded-md bg-white px-3 py-2 text-sm text-slate-700">
          <h5 className="whitespace-pre-wrap break-words font-medium text-slate-900">{testCase.scenario}</h5>
          <ol className="list-decimal space-y-1 pl-5">
            {testCase.steps.map((step, stepIndex) => (
              <li key={stepIndex} className="whitespace-pre-wrap break-words">{step}</li>
            ))}
          </ol>
          <p className="whitespace-pre-wrap break-words">
            <span className="mr-2 font-medium text-slate-900">预期结果</span>{testCase.expected}
          </p>
        </section>
      )}
      {item.recordedAt && (
        <p className="text-xs text-slate-600">保存于 <AcceptanceTime recordedAt={item.recordedAt} /></p>
      )}
      {item.evidenceUrl && <AcceptanceEvidenceLink url={item.evidenceUrl} />}
      {readOnly ? (
        <>
          {item.note && <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{item.note}</p>}
          {savedDraft && (
            <section aria-label={"复测草稿" + suffix} className="space-y-1 rounded-md bg-white px-3 py-2 text-sm text-slate-700">
              <h5 className="font-medium text-slate-900">复测草稿 · {REVIEW_ACCEPTANCE_STATUS_LABELS[savedDraft.status]}</h5>
              {savedDraft.note && <p className="whitespace-pre-wrap break-words">{savedDraft.note}</p>}
              {savedDraft.evidenceUrl && <AcceptanceEvidenceLink url={savedDraft.evidenceUrl} />}
            </section>
          )}
        </>
      ) : (
        <form noValidate className="space-y-2" onSubmit={(event) => {
          event.preventDefault();
          if (canSave && !busy && onSave(item.requirementId, status, note, submittedEvidence)) setEvidenceDraft(undefined);
        }}>
          <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
            验收结果
            <select
              aria-label={"验收结果" + suffix}
              className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm disabled:opacity-60"
              value={status}
              disabled={busy}
              onChange={(event) => setForm({ ...form, status: event.target.value as ReviewAcceptanceStatus })}
            >
              {statuses.map((option) => (
                <option key={option} value={option}>{REVIEW_ACCEPTANCE_STATUS_LABELS[option]}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm text-slate-700">
            验收备注（可选）
            <Textarea
              aria-label={"验收备注" + suffix}
              className="min-h-0 resize-y bg-white"
              rows={2}
              value={note}
              disabled={busy}
              onChange={(event) => setForm({ ...form, note: event.target.value })}
            />
          </label>
          {status !== "pending" && (
            <label className="grid gap-1.5 text-sm text-slate-700">
              证据链接（可选）
              <Input
                type="url"
                aria-label={"证据链接" + suffix}
                className="bg-white"
                value={evidenceUrl}
                placeholder="https://…"
                disabled={busy}
                onChange={(event) => setEvidenceDraft({ savedUrl, handoffAt: retestRequestedAt, value: event.target.value })}
              />
            </label>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="outline" size="sm" disabled={busy || !canSave} aria-label={`保存 ${item.requirementId} ${resultLabel}`}>
              保存{resultLabel}
            </Button>
            {retestRequestedAt && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || !draftChanged}
                aria-label={`保存 ${item.requirementId} 复测草稿`}
                onClick={() => onSaveRetestDraft(item.requirementId, { status, note, evidenceUrl: submittedEvidence })}
              >
                保存复测草稿
              </Button>
            )}
            {savedDraft && (
              <p aria-live="polite" className="text-xs text-slate-600">
                {draftChanged ? "复测草稿有未保存更改" : "已保存复测草稿"}
              </p>
            )}
          </div>
        </form>
      )}
      {item.status === "failed" && (
        <>
          {readOnly ? (
            item.repairNote && (
              <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">
                <span className="mr-2 font-medium text-slate-900">修复说明</span>{item.repairNote}
              </p>
            )
          ) : (
            <AcceptanceRepairForm
              key={item.repairNote ?? ""}
              item={item}
              busy={busy}
              onSaveRepair={onSaveRepair}
              onSaveAndHandoff={retestRequestedAt ? undefined : (note) => {
                if (onSaveRepairAndHandoff(item.requirementId, note)) setEvidenceDraft(undefined);
              }}
            />
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
              {REVIEW_TASK_ACCEPTANCE_LABELS[retestRequestedAt ? "retest" : "repair"]}
            </span>
            {retestRequestedAt && <RetestHandoffTime requestedAt={retestRequestedAt} />}
            {!readOnly && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => {
                  if (onSetRetestRequested(item.requirementId, !retestRequestedAt)) setEvidenceDraft(undefined);
                }}
                aria-label={retestRequestedAt ? `撤回 ${item.requirementId} 复测交接` : `标记 ${item.requirementId} 待复测`}
              >
                {retestRequestedAt ? "撤回复测交接" : "标记待复测"}
              </Button>
            )}
            {!readOnly && retestRequestedAt && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => onGenerateRetestAdvice(item.requirementId)}
                aria-label={`${adviceAction} ${item.requirementId} 复测建议`}
              >
                {adviceAction}复测建议
              </Button>
            )}
          </div>
          {item.retestAdvice && (
            <RetestAdviceDetails
              advice={item.retestAdvice}
              label={"复测建议" + suffix}
              requirementId={item.requirementId}
              completedSteps={item.retestCompletedSteps}
              onToggleStep={!readOnly && !busy && retestRequestedAt ? (stepIndex, completed) => {
                onSetRetestStepCompleted(item.requirementId, stepIndex, completed);
              } : undefined}
            />
          )}
        </>
      )}
      {item.history && item.history.length > 0 && (
        <details className="border-t border-slate-200 pt-2">
          <summary className="cursor-pointer text-sm font-medium text-slate-700">复测记录</summary>
          <ol className="mt-2 space-y-2">
            {item.history.slice().reverse().map((entry, index) => (
              <li key={index} className="space-y-1 rounded-md bg-white px-3 py-2 text-sm text-slate-700">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${statusStyles[entry.status]}`}>
                    {REVIEW_ACCEPTANCE_STATUS_LABELS[entry.status]}
                  </span>
                  {entry.recordedAt && <span className="text-xs text-slate-600"><AcceptanceTime recordedAt={entry.recordedAt} /></span>}
                </div>
                {entry.note && <p className="whitespace-pre-wrap break-words">{entry.note}</p>}
                {entry.evidenceUrl && <AcceptanceEvidenceLink url={entry.evidenceUrl} />}
                {entry.status === "failed" && entry.repairNote && (
                  <p className="whitespace-pre-wrap break-words">
                    <span className="mr-2 font-medium text-slate-900">修复说明</span>{entry.repairNote}
                  </p>
                )}
                {entry.status === "failed" && entry.retestRequestedAt && (
                  <RetestHandoffTime requestedAt={entry.retestRequestedAt} />
                )}
                {entry.status === "failed" && entry.retestAdvice && (
                  <RetestAdviceDetails
                    advice={entry.retestAdvice}
                    label={"复测记录中的复测建议" + suffix}
                    requirementId={item.requirementId}
                    completedSteps={entry.retestCompletedSteps}
                  />
                )}
              </li>
            ))}
          </ol>
        </details>
      )}
    </li>
  );
}

export function ReviewAcceptanceChecklist({
  items, counts, plan, summary, completedAt, canComplete, canGenerateSummary, readOnly, busy, focusRequest,
  onSetCompleted, onGenerate, onGenerateSummary, onExportIssues, onSave, onSaveRetestDraft,
  onSaveRepair, onSaveRepairAndHandoff, onSetRetestRequested, onGenerateRetestAdvice, onSetRetestStepCompleted,
}: Props) {
  const [failedOnly, setFailedOnly] = useState(false);
  const focusRow = useRef<HTMLLIElement>(null);
  const casesByRequirement = new Map(plan?.cases.map((testCase) => [testCase.requirementId, testCase]));
  const locked = readOnly || Boolean(completedAt);

  useEffect(() => {
    const row = focusRow.current;
    if (!focusRequest || !row || row.hidden) return;
    row.focus({ preventScroll: true });
    row.scrollIntoView?.({ block: "nearest" });
  }, [focusRequest]);

  return (
    <section aria-labelledby="review-acceptance-title" className="space-y-3 border-t border-slate-200 pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="review-acceptance-title" className="font-semibold text-slate-900">验收清单</h3>
        <div aria-live="polite" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
          {statuses.map((status) => <span key={status}>{REVIEW_ACCEPTANCE_STATUS_LABELS[status]} {counts[status]} 项</span>)}
        </div>
      </div>
      {completedAt && (
        <p role="status" className="flex flex-wrap items-baseline gap-x-2 text-sm text-emerald-900">
          <span className="font-semibold">验收已完成</span>
          <AcceptanceTime recordedAt={completedAt} />
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!readOnly && (
          completedAt ? (
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onSetCompleted(false)}>
              撤回验收确认
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onGenerate}>
                {plan ? "重新生成验收用例" : "生成验收用例"}
              </Button>
              <Button type="button" size="sm" disabled={busy || !canComplete}
                onClick={() => onSetCompleted(true)} className="bg-emerald-900 text-white hover:bg-emerald-800">
                确认验收完成
              </Button>
            </>
          )
        )}
        <Button type="button" variant={failedOnly ? "secondary" : "outline"} size="sm"
          aria-pressed={failedOnly} onClick={() => setFailedOnly(!failedOnly)}>
          仅看未通过
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={busy || counts.failed === 0}
          onClick={onExportIssues}>
          导出问题清单
        </Button>
        {!locked && !canComplete && <p className="basis-full text-sm text-slate-600">全部条目通过后可确认验收完成</p>}
      </div>
      {completedAt && (canGenerateSummary || summary) && (
        <section aria-labelledby="review-acceptance-summary-title" className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 id="review-acceptance-summary-title" className="font-semibold text-slate-900">验收交付摘要</h4>
            {canGenerateSummary && (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onGenerateSummary}>
                {summary ? "重新生成验收交付摘要" : "生成验收交付摘要"}
              </Button>
            )}
          </div>
          {summary && (
            <>
              <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{summary.text}</p>
              <p className="break-words text-xs text-slate-600">
                生成模型 {getReviewModelLabel(summary.model)} · {summary.model.model}
              </p>
            </>
          )}
        </section>
      )}
      {plan && (
        <p className="break-words text-sm text-slate-600">
          用例由 {getReviewModelLabel(plan.model)} · {plan.model.model} 生成。
          {!locked && "请手动执行用例，再记录实际结果。"}
        </p>
      )}
      {failedOnly && counts.failed === 0 && <p className="text-sm text-slate-600">当前没有未通过的验收项。</p>}
      <ul className="space-y-3">
        {items.map((item) => (
          <AcceptanceRow
            key={JSON.stringify([item.requirementId, item.status, item.note, item.history?.length])}
            item={item}
            testCase={casesByRequirement.get(item.requirementId)}
            hidden={failedOnly && item.status !== "failed"}
            rowRef={focusRequest?.requirementId === item.requirementId ? focusRow : undefined}
            readOnly={locked}
            busy={busy}
            onSave={onSave}
            onSaveRetestDraft={onSaveRetestDraft}
            onSaveRepair={onSaveRepair}
            onSaveRepairAndHandoff={onSaveRepairAndHandoff}
            onSetRetestRequested={onSetRetestRequested}
            onGenerateRetestAdvice={onGenerateRetestAdvice}
            onSetRetestStepCompleted={onSetRetestStepCompleted}
          />
        ))}
      </ul>
    </section>
  );
}
