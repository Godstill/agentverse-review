import { constants } from "node:fs";
import { access, lstat, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createLocalResponsesCompletion, createReviewModuleServer } from "../local-review-runtime.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const datasets = new Map([
  ["regression", new URL("requirement-review-cases.json", import.meta.url)],
  ["holdout", new URL("requirement-review-holdout-cases.json", import.meta.url)],
]);
const usage = "node scripts/eval/requirement-review.mjs --relay http://127.0.0.1:3000 --model <模型 ID> [--suite regression|holdout] [--case <案例 ID>] [--out <新建 JSON 路径>]";

class BenchmarkCliError extends Error {}

async function readCases(datasetUrl, caseId) {
  const cases = JSON.parse(await readFile(datasetUrl, "utf8"));
  if (!Array.isArray(cases)) throw new BenchmarkCliError("评测案例文件必须是 JSON 数组。");
  if (caseId === undefined) return cases;
  const selected = cases.filter((item) => item?.id === caseId);
  if (!selected.length) throw new BenchmarkCliError("未找到指定的评测案例。");
  return selected;
}

function readOptions() {
  try {
    return parseArgs({ options: {
      help: { type: "boolean", short: "h" },
      relay: { type: "string" },
      model: { type: "string" },
      suite: { type: "string", default: "regression" },
      case: { type: "string" },
      out: { type: "string" },
    } }).values;
  } catch {
    throw new BenchmarkCliError("参数格式有误。使用 --help 查看命令格式。");
  }
}

function readRelayOrigin(value) {
  if (!/^http:\/\/127\.0\.0\.1(?::\d{1,5})?\/?$/.test(value ?? "")) {
    throw new BenchmarkCliError("--relay 需要本机中转的地址，例如 http://127.0.0.1:3000。");
  }
  try {
    return new URL(value).origin;
  } catch {
    throw new BenchmarkCliError("--relay 的端口无效。");
  }
}

async function prepareOutput(value) {
  if (value === undefined) return undefined;
  if (!value.trim()) throw new BenchmarkCliError("--out 需要新建文件的路径。");
  const path = resolve(value);
  try {
    await lstat(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw new BenchmarkCliError("无法检查报告路径。");
    await access(dirname(path), constants.W_OK).catch(() => {
      throw new BenchmarkCliError("报告的父目录不存在或不可写。");
    });
    return path;
  }
  throw new BenchmarkCliError("报告已存在，请使用新的 --out 路径。");
}

async function main() {
  const options = readOptions();
  if (options.help) {
    process.stdout.write(usage + "\n");
    return;
  }
  const datasetUrl = datasets.get(options.suite);
  if (!datasetUrl) throw new BenchmarkCliError("--suite 需要选择 regression 或 holdout。");
  const origin = readRelayOrigin(options.relay);
  const model = options.model?.trim();
  if (!model) throw new BenchmarkCliError("--model 需要中转站使用的模型 ID。");
  const output = await prepareOutput(options.out);
  const cases = await readCases(datasetUrl, options.case);
  const vite = await createReviewModuleServer(root);
  try {
    const { ResponsesModelClient } = await vite.ssrLoadModule("/src/common/lib/ai-service/responses-client.ts");
    const { runReviewBenchmark } = await vite.ssrLoadModule("/src/common/features/requirement-review/services/review-benchmark.ts");
    const result = await runReviewBenchmark(cases, model, createLocalResponsesCompletion(ResponsesModelClient, origin, model), (id) => {
      process.stderr.write(`正在评测 ${id}\n`);
    });
    const report = JSON.stringify({ ...result, dataset: { ...result.dataset, suite: options.suite } }, null, 2) + "\n";
    if (output) {
      await writeFile(output, report, { flag: "wx", encoding: "utf8" }).catch(() => {
        throw new BenchmarkCliError("报告写入失败，请检查 --out 路径是否仍可新建文件。");
      });
      process.stderr.write("评测报告已写入。\n");
    } else {
      process.stdout.write(report);
    }
    if (result.dataset.pairedCases === 0) {
      process.stderr.write("没有两种流程均成功的案例，本次无法比较评审质量。\n");
      process.exitCode = 1;
    }
  } finally {
    await vite.close();
  }
}

main().catch((error) => {
  process.stderr.write((error instanceof BenchmarkCliError ? error.message : "评测未完成，请检查本机环境和案例文件。") + "\n");
  process.exitCode = 1;
});
