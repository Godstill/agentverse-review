import type { RequirementReview, ReviewQuestion, ReviewVersion } from "../types";

const questionKey = (value: string) => value.replace(/\s+/g, "").replace(/[?？。.!！]+$/, "");

/** Models may add questions, but only a user can answer an existing one. */
export function normalizeQuestions(values: unknown[], previous: ReviewQuestion[] = []): ReviewQuestion[] {
  const questions = previous.map((question) => ({ ...question }));
  let nextId = Math.max(0, ...previous.map(({ id }) => Number(id.replace(/^Q/, "")) || 0)) + 1;
  for (const value of values) {
    const item = typeof value === "string"
      ? { question: value, blocking: true }
      : value as { id?: string; question?: unknown; blocking?: unknown } | null;
    if (!item || typeof item.question !== "string" || !item.question.trim() || typeof item.blocking !== "boolean") {
      throw new Error("澄清问题须包含问题文本和是否影响交付的标记。");
    }
    const question = item.question.trim();
    const sameId = questions.find((existing) => existing.id === item.id);
    if (sameId && questionKey(sameId.question) !== questionKey(question)) {
      throw new Error("模型更改了已有澄清问题 " + sameId.id + "，请重试。");
    }
    if (sameId || questions.some((existing) => questionKey(existing.question) === questionKey(question))) continue;
    questions.push({ id: "Q" + nextId++, question, blocking: item.blocking, answer: "", status: "pending" });
  }
  return questions;
}

export function isVersionReadyForApproval(version: ReviewVersion | undefined): boolean {
  return Boolean(version?.review &&
    !version.review.issues.some(({ severity }) => severity === "blocking") &&
    version.draft.questions.every((question) =>
      question.status === "applied" ? Boolean(question.answer.trim())
        : question.status === "pending" && !question.blocking
    ));
}

/** Keep the original storage key so upgrading never hides a user's task. */
export function deserializeReview(serialized: string): RequirementReview | null {
  const stored = JSON.parse(serialized) as RequirementReview | null;
  if (!stored) return null;
  const knownIds = new Map<string, string>();
  let nextId = 1;
  for (const version of stored.versions) {
    for (const raw of version.draft.questions as (ReviewQuestion | string)[]) {
      if (typeof raw !== "string") nextId = Math.max(nextId, (Number(raw.id?.replace(/^Q/, "")) || 0) + 1);
    }
  }
  const run = {
    ...stored,
    versions: stored.versions.map((version) => ({
      ...version,
      draft: {
        ...version.draft,
        questions: (version.draft.questions as (ReviewQuestion | string)[]).map((raw): ReviewQuestion => {
          const item = typeof raw === "string" ? { question: raw } : raw;
          const key = questionKey(item.question);
          const id = ("id" in item && item.id) || knownIds.get(key) || "Q" + nextId++;
          knownIds.set(key, id);
          const answer = ("answer" in item && item.answer || "").trim();
          return {
            id, question: item.question,
            blocking: "blocking" in item ? item.blocking : true,
            answer,
            status: answer ? ("status" in item && item.status === "applied" ? "applied" : "answered") : "pending",
          };
        }),
      },
    })),
  };
  if (run.approvedAt && !isVersionReadyForApproval(run.versions[run.versions.length - 1])) {
    delete run.approvedAt;
    delete run.acceptanceCompletedAt;
    delete run.acceptanceSummary;
  }
  return run;
}
