import type { RequirementItem, ReviewAcceptanceCase } from "../types";

function readCaseText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("验收用例的" + field + "为空或格式有误。");
  return value.trim();
}

export function readReviewAcceptanceCases(
  value: unknown,
  requirements: readonly RequirementItem[],
): ReviewAcceptanceCase[] {
  if (!Array.isArray(value)) throw new Error("验收用例必须是列表。");

  const coverageError = "验收用例须与需求编号一一对应。";
  if (value.length !== requirements.length) throw new Error(coverageError);

  const requirementIds = new Set(requirements.map(({ id }) => id));
  const cases = new Map<string, ReviewAcceptanceCase>();
  for (const row of value) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("验收用例条目格式有误。");
    const { requirementId, scenario, steps, expected } = row as Record<string, unknown>;
    const id = readCaseText(requirementId, "需求编号");
    if (!requirementIds.has(id) || cases.has(id)) throw new Error(coverageError);
    if (!Array.isArray(steps) || !steps.length) throw new Error("每条验收用例须包含至少一个操作步骤。");

    cases.set(id, {
      requirementId: id,
      scenario: readCaseText(scenario, "场景"),
      steps: Array.from(steps, (step) => readCaseText(step, "操作步骤")),
      expected: readCaseText(expected, "预期结果"),
    });
  }

  return requirements.map(({ id }) => cases.get(id)!);
}
