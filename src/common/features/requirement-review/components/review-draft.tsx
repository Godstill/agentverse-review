import { FileText, ListChecks } from "lucide-react";
import { getReviewModelLabel, type ReviewVersion } from "../types";
import { Button } from "@/common/components/ui/button";
import { ReviewQuestion } from "./review-question";

interface Props {
  version: ReviewVersion;
  selfReview: boolean;
  selectedIds: string[];
  editable: boolean;
  busy: boolean;
  unansweredBlockingCount: number;
  unappliedAnswerCount: number;
  onToggleIssue: (id: string) => void;
  onSaveQuestionAnswer: (id: string, answer: string) => void;
  onApplyClarifications: () => void;
}

export function ReviewDraft({
  version, selfReview, selectedIds, editable, busy, unansweredBlockingCount, unappliedAnswerCount,
  onToggleIssue, onSaveQuestionAnswer, onApplyClarifications,
}: Props) {
  const { draft, analyst, review, addressedIssues } = version;
  return (
    <div className="space-y-6">
      <section aria-labelledby="draft-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="draft-heading" className="flex items-center gap-2 font-semibold text-slate-900">
            <FileText className="size-4 text-emerald-700" aria-hidden="true" />
            需求草稿
          </h3>
          <span className="text-xs text-slate-500 [overflow-wrap:anywhere]">
            {getReviewModelLabel(analyst)} · {analyst.model}
          </span>
        </div>
        <p className="whitespace-pre-wrap text-sm leading-6 text-slate-700 [overflow-wrap:anywhere]">{draft.summary}</p>
        {draft.requirements.map((item) => (
          <article key={item.id} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 [overflow-wrap:anywhere]">
            <h4 className="text-sm font-semibold text-slate-900">
              <span className="mr-2 font-mono text-xs text-emerald-800">{item.id}</span>{item.title}
            </h4>
            <p className="whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.rule}</p>
            <div className="border-t border-slate-200 pt-2 text-sm leading-6 text-slate-700">
              <span className="mr-2 font-medium text-slate-900">验收条件</span>{item.acceptance}
            </div>
          </article>
        ))}
        {draft.questions.length > 0 && (
          <section aria-labelledby="questions-heading" className="space-y-3 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-950">
            <h4 id="questions-heading" className="font-semibold">需求澄清与用户决定</h4>
            {editable && (
              <p>
                {unansweredBlockingCount > 0 ? "还有 " + unansweredBlockingCount + " 个关键问题待回答。" : "关键问题均已回答。"}
                保存后需要应用答复并重新评审，才能确认交付。
              </p>
            )}
            {draft.questions.map((question) => (
              <ReviewQuestion
                key={question.id + ":" + question.status + ":" + question.answer + ":" + editable}
                question={question}
                editable={editable}
                busy={busy}
                onSave={onSaveQuestionAnswer}
              />
            ))}
            {editable && (
              <div className="space-y-2">
                <Button variant="outline" disabled={busy || !unappliedAnswerCount} onClick={onApplyClarifications}>
                  应用答复并重新评审
                </Button>
                {unappliedAnswerCount > 0 && <p>{unappliedAnswerCount} 条答复已保存，尚未纳入当前草稿。</p>}
              </div>
            )}
          </section>
        )}
        {addressedIssues.length > 0 && (
          <details className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-700">
            <summary className="cursor-pointer font-medium">本次处理的评审意见</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {addressedIssues.map((issue) => <li key={issue.id}>{issue.requirementId} · {issue.problem}</li>)}
            </ul>
          </details>
        )}
      </section>

      <section aria-labelledby="issues-heading" className="space-y-3 border-t border-slate-200 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="issues-heading" className="flex items-center gap-2 font-semibold text-slate-900">
            <ListChecks className="size-4 text-emerald-700" aria-hidden="true" />
            {selfReview ? "自审意见" : "评审意见"}
          </h3>
          {review && (
            <span className="text-xs text-slate-500 [overflow-wrap:anywhere]">
              {getReviewModelLabel(review.reviewer)} · {review.reviewer.model}
            </span>
          )}
        </div>
        {!review && <p className="text-sm text-slate-500">等待评审结果。</p>}
        {review?.issues.length === 0 && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">本版未发现需要调整的条目。</p>}
        {review?.issues.map((issue) => (
          <label key={issue.id} className="flex items-start gap-3 rounded-lg border border-slate-200 px-3 py-3 text-sm [overflow-wrap:anywhere]">
            {editable && (
              <input
                type="checkbox"
                aria-label={"选择意见 " + issue.id + " · " + issue.requirementId}
                className="mt-1 size-4 shrink-0 accent-emerald-700"
                disabled={busy}
                checked={selectedIds.includes(issue.id)}
                onChange={() => onToggleIssue(issue.id)}
              />
            )}
            <span className="min-w-0 space-y-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-slate-600">{issue.requirementId}</span>
                <span className={issue.severity === "blocking"
                  ? "rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900"
                  : "rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700"}>
                  {issue.severity === "blocking" ? "阻塞交付" : "改进建议"}
                </span>
              </span>
              <span className="block font-medium text-slate-800">{issue.problem}</span>
              <span className="block leading-6 text-slate-600">{issue.suggestion}</span>
            </span>
          </label>
        ))}
      </section>
    </div>
  );
}
