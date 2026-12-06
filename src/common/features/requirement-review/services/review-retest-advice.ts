import type { ReviewRetestAdvice } from "../types";

export function readReviewRetestAdviceContent(value: unknown): Omit<ReviewRetestAdvice, "model"> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("复测建议格式有误。");

  const { steps, expected } = value as Record<string, unknown>;
  if (!Array.isArray(steps) || !steps.length) throw new Error("复测建议须包含至少一个操作步骤。");
  if (typeof expected !== "string" || !expected.trim()) throw new Error("复测建议的预期结果为空或格式有误。");

  return {
    steps: Array.from(steps, (step: unknown) => {
      if (typeof step !== "string" || !step.trim()) throw new Error("复测建议的操作步骤为空或格式有误。");
      return step.trim();
    }),
    expected: expected.trim(),
  };
}

export function readReviewRetestCompletedSteps(value: unknown, stepCount: number): number[] {
  if (!Array.isArray(value)) return [];
  const indexes = value.filter((index: unknown): index is number =>
    typeof index === "number" && Number.isInteger(index) && index >= 0 && index < stepCount);
  return [...new Set(indexes)].sort((first, second) => first - second);
}
