import {
  getReviewQuestionTypeLabel,
  REVIEW_QUESTION_STATUS_LABELS,
  type RequirementItem,
  type ReviewQuestion,
  type ReviewVersion,
} from "../types";

export type ReviewDiffField = { label: string; before: string | null; after: string | null };

export type ReviewDiffEntry = {
  id: string;
  title: string;
  kind: "added" | "removed" | "changed";
  fields: ReviewDiffField[];
};

export type ReviewVersionDiff = {
  summary: ReviewDiffField | null;
  requirements: ReviewDiffEntry[];
  questions: ReviewDiffEntry[];
};

type FieldReader<T> = { label: string; read: (item: T) => string };

const REQUIREMENT_FIELDS: FieldReader<RequirementItem>[] = [
  { label: "标题", read: (item) => item.title },
  { label: "业务规则", read: (item) => item.rule },
  { label: "验收条件", read: (item) => item.acceptance },
];

const QUESTION_FIELDS: FieldReader<ReviewQuestion>[] = [
  { label: "问题", read: (item) => item.question },
  { label: "类型", read: (item) => getReviewQuestionTypeLabel(item.blocking) },
  { label: "用户答复", read: (item) => item.answer },
  { label: "处理状态", read: (item) => REVIEW_QUESTION_STATUS_LABELS[item.status] },
];

function compareEntries<T extends { id: string }>(
  before: readonly T[],
  after: readonly T[],
  getTitle: (item: T) => string,
  fields: readonly FieldReader<T>[],
): ReviewDiffEntry[] {
  const oldById = new Map(before.map((item) => [item.id, item] as const));
  const changes: ReviewDiffEntry[] = [];

  function addChange(item: T, previous: T | null, current: T | null) {
    const details = fields.map(({ label, read }) => ({
      label,
      before: previous ? read(previous) : null,
      after: current ? read(current) : null,
    })).filter((field) => field.before !== field.after);

    if (details.length) {
      changes.push({
        id: item.id,
        title: getTitle(item),
        kind: previous ? (current ? "changed" : "removed") : "added",
        fields: details,
      });
    }
  }

  for (const item of after) {
    addChange(item, oldById.get(item.id) ?? null, item);
    oldById.delete(item.id);
  }
  for (const removed of oldById.values()) {
    addChange(removed, removed, null);
  }

  return changes;
}

export function compareReviewVersions(before: ReviewVersion, after: ReviewVersion): ReviewVersionDiff {
  const oldDraft = before.draft;
  const newDraft = after.draft;
  return {
    summary: oldDraft.summary === newDraft.summary ? null : {
      label: "用户目标",
      before: oldDraft.summary,
      after: newDraft.summary,
    },
    requirements: compareEntries(oldDraft.requirements, newDraft.requirements, (item) => item.title, REQUIREMENT_FIELDS),
    questions: compareEntries(oldDraft.questions, newDraft.questions, (item) => item.question, QUESTION_FIELDS),
  };
}
