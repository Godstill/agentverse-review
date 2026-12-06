import type { ChatMessage } from "@/common/lib/ai-service";
import { SupportedAIProvider } from "@/common/types/ai";
import { analyzeAndSelfReviewRequirement, analyzeRequirement, reviewDraft } from "../managers/review-model.manager";
import type { RequirementDraft, ReviewIssue, ReviewModel } from "../types";
import { isVersionReadyForApproval } from "./review-clarifications";

const categories = ["conflict", "missing", "unverifiable", "clean"] as const;
type Category = typeof categories[number];
type Strategy = "singleAgent" | "multiAgent";

interface BenchmarkCase {
  id: string;
  title: string;
  brief: string;
  category: Category;
  expectedBlock: boolean;
  annotation: string;
  pairId?: string;
}

interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

type BenchmarkCompletion = (messages: ChatMessage[]) => Promise<{ text: string; usage?: TokenUsage }>;

interface RunCost {
  elapsedMs: number;
  modelRequests: number;
  usage: TokenUsage & { measuredRequests: number };
}

type BenchmarkRun = RunCost & (
  | { status: "ok"; blocked: boolean; draft: RequirementDraft; issues: ReviewIssue[] }
  | { status: "request-error" | "invalid-output" }
);

type BenchmarkRow = BenchmarkCase & Record<Strategy, BenchmarkRun>;

function readCases(input: unknown): BenchmarkCase[] {
  if (!Array.isArray(input) || !input.length) throw new Error("评测至少需要一个案例。");
  const ids = new Set<string>();
  const labelsByPair = new Map<string, Set<boolean>>();
  return input.map((entry: unknown, index) => {
    if (!entry || typeof entry !== "object") throw new Error(`案例 ${index + 1} 格式无效。`);
    const { id, title, brief, category: categoryValue, expectedBlock, annotation, pairId } = entry as Record<string, unknown>;
    const category = categories.find((value) => value === categoryValue);
    if (typeof id !== "string" || !id.trim() || typeof title !== "string" || !title.trim() ||
      typeof brief !== "string" || !brief.trim() || typeof annotation !== "string" || !annotation.trim() ||
      !category || expectedBlock !== (category !== "clean") || ids.has(id)) {
      throw new Error(`案例 ${index + 1} 的内容、标注或编号无效。`);
    }
    ids.add(id);
    const benchmarkCase = { id, title, brief, category, expectedBlock, annotation };
    if (pairId === undefined) return benchmarkCase;
    if (typeof pairId !== "string" || !pairId.trim()) throw new Error(`案例 ${index + 1} 的场景组编号无效。`);
    const labels = labelsByPair.get(pairId) ?? new Set<boolean>();
    if (labels.has(expectedBlock)) throw new Error("同一场景组内只能各有一个应拦截和应放行案例。");
    labels.add(expectedBlock);
    labelsByPair.set(pairId, labels);
    return { ...benchmarkCase, pairId };
  });
}

async function runStrategy(
  strategy: Strategy,
  { title, brief }: BenchmarkCase,
  binding: ReviewModel,
  complete: BenchmarkCompletion,
): Promise<BenchmarkRun> {
  const start = performance.now();
  let modelRequests = 0;
  let transportFailed = false;
  const usage = { inputTokens: 0, outputTokens: 0, measuredRequests: 0 };
  const cost = (): RunCost => ({ elapsedMs: Math.round(performance.now() - start), modelRequests, usage });
  async function measuredCompletion(messages: ChatMessage[]) {
    modelRequests += 1;
    try {
      const result = await complete(messages);
      if (result.usage) {
        usage.inputTokens += result.usage.inputTokens;
        usage.outputTokens += result.usage.outputTokens;
        usage.measuredRequests += 1;
      }
      return result.text;
    } catch (failure) {
      transportFailed = true;
      throw failure;
    }
  }

  try {
    let draft: RequirementDraft;
    let issues: ReviewIssue[];
    if (strategy === "singleAgent") {
      ({ draft, issues } = await analyzeAndSelfReviewRequirement({ title, brief }, binding, "", measuredCompletion));
    } else {
      draft = await analyzeRequirement({ title, brief }, binding, "", measuredCompletion);
      issues = await reviewDraft(brief, draft, binding, "", measuredCompletion);
    }
    const blocked = !isVersionReadyForApproval({ draft, analyst: binding, addressedIssues: [], review: { reviewer: binding, issues } });
    return { status: "ok", blocked, draft, issues, ...cost() };
  } catch {
    return { status: transportFailed ? "request-error" : "invalid-output", ...cost() };
  }
}

function rate(count: number, total: number) {
  return { count, total, rate: total ? count / total : null };
}

function summarizeScenarioPairs(rows: BenchmarkRow[], comparableCases: ReadonlySet<BenchmarkRow>) {
  const groups = new Map<string, BenchmarkRow[]>();
  for (const row of rows) {
    if (!row.pairId) continue;
    const group = groups.get(row.pairId) ?? [];
    group.push(row);
    groups.set(row.pairId, group);
  }
  if (!groups.size) return undefined;

  const comparable = [...groups.values()].filter((group) => group.length === 2 && group.every((row) => comparableCases.has(row)));
  const correctPairs = (strategy: Strategy) => rate(comparable.filter((group) => group.every((row) => {
    const run = row[strategy];
    return run.status === "ok" && run.blocked === row.expectedBlock;
  })).length, comparable.length);
  return {
    totalPairs: groups.size,
    comparedPairs: comparable.length,
    singleAgent: correctPairs("singleAgent"),
    multiAgent: correctPairs("multiAgent"),
  };
}

function summarize(rows: BenchmarkRow[], paired: BenchmarkRow[], strategy: Strategy) {
  const runs = rows.map((row) => row[strategy]);
  const expectedBlocked = paired.filter(({ expectedBlock }) => expectedBlock);
  const expectedClear = paired.filter(({ expectedBlock }) => !expectedBlock);
  const wasBlocked = (row: BenchmarkRow) => {
    const run = row[strategy];
    return run.status === "ok" && run.blocked;
  };
  const modelRequests = runs.reduce((total, run) => total + run.modelRequests, 0);
  const usage = runs.reduce((total, run) => ({
    inputTokens: total.inputTokens + run.usage.inputTokens,
    outputTokens: total.outputTokens + run.usage.outputTokens,
    measuredRequests: total.measuredRequests + run.usage.measuredRequests,
  }), { inputTokens: 0, outputTokens: 0, measuredRequests: 0 });
  return {
    blockingRecall: rate(expectedBlocked.filter(wasBlocked).length, expectedBlocked.length),
    falseBlockRate: rate(expectedClear.filter(wasBlocked).length, expectedClear.length),
    successfulCases: runs.filter(({ status }) => status === "ok").length,
    requestErrors: runs.filter(({ status }) => status === "request-error").length,
    invalidOutputs: runs.filter(({ status }) => status === "invalid-output").length,
    meanElapsedMs: Math.round(runs.reduce((total, run) => total + run.elapsedMs, 0) / runs.length),
    modelRequests,
    usage: { ...usage, complete: usage.measuredRequests === modelRequests },
  };
}

export async function runReviewBenchmark(
  input: unknown,
  model: string,
  complete: BenchmarkCompletion,
  onCase?: (id: string) => void,
) {
  const cases = readCases(input);
  if (!model.trim()) throw new Error("评测需要填写模型 ID。");
  const binding: ReviewModel = { provider: SupportedAIProvider.OPENAI, model, viaRelay: true };
  const rows: BenchmarkRow[] = [];
  for (const [index, entry] of cases.entries()) {
    onCase?.(entry.id);
    const order: [Strategy, Strategy] = index % 2 === 0 ? ["singleAgent", "multiAgent"] : ["multiAgent", "singleAgent"];
    const first = await runStrategy(order[0], entry, binding, complete);
    const second = await runStrategy(order[1], entry, binding, complete);
    rows.push(order[0] === "singleAgent"
      ? { ...entry, singleAgent: first, multiAgent: second }
      : { ...entry, singleAgent: second, multiAgent: first });
  }
  const paired = rows.filter(({ singleAgent, multiAgent }) => singleAgent.status === "ok" && multiAgent.status === "ok");
  const scenarioPairs = summarizeScenarioPairs(rows, new Set(paired));
  return {
    schemaVersion: 1,
    model,
    dataset: { caseCount: rows.length, pairedCases: paired.length },
    strategies: { singleAgent: summarize(rows, paired, "singleAgent"), multiAgent: summarize(rows, paired, "multiAgent") },
    ...(scenarioPairs ? { scenarioPairs } : {}),
    cases: rows,
  };
}
