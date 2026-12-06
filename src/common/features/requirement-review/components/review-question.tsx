import { useState } from "react";
import { Button } from "@/common/components/ui/button";
import { getReviewQuestionTypeLabel, REVIEW_QUESTION_STATUS_LABELS, type ReviewQuestion as ReviewQuestionData } from "../types";

interface Props {
  question: ReviewQuestionData;
  editable: boolean;
  busy: boolean;
  onSave: (id: string, answer: string) => void;
}

export function ReviewQuestion({ question, editable, busy, onSave }: Props) {
  const [answer, setAnswer] = useState(question.answer);
  const changed = answer.trim() !== question.answer;

  return (
    <article className="space-y-3 rounded-lg border border-amber-200 bg-white/70 p-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-mono font-semibold">{question.id}</span>
        <span className="rounded bg-amber-100 px-1.5 py-0.5">{getReviewQuestionTypeLabel(question.blocking)}</span>
        <span className="text-slate-600">{REVIEW_QUESTION_STATUS_LABELS[question.status]}</span>
      </div>
      <p className="whitespace-pre-wrap font-medium">{question.question}</p>
      {editable ? (
        <form className="space-y-2" onSubmit={(event) => {
          event.preventDefault();
          onSave(question.id, answer);
        }}>
          <label className="grid gap-1.5 text-slate-700">
            回答 {question.id}
            <textarea
              required
              rows={3}
              disabled={busy}
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              className="w-full resize-y rounded-md border border-input bg-white px-3 py-2 text-sm leading-6 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
              placeholder="填写已确认的业务事实或决定"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="outline" size="sm" aria-label={"保存 " + question.id + " 答复"} disabled={busy || !answer.trim() || !changed}>
              保存答复
            </Button>
            {changed && <span className="text-xs text-amber-900">有未保存的修改</span>}
          </div>
        </form>
      ) : (
        <p className="whitespace-pre-wrap text-slate-700">{question.answer ? "已保存答复：" + question.answer : "尚未回答。"}</p>
      )}
    </article>
  );
}
