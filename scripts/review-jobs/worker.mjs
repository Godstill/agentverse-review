import { parentPort, workerData } from "node:worker_threads";
import { openReviewJobStore, REVIEW_JOB_LEASE_MS } from "../../server/review-jobs/store.ts";
import { createLocalResponsesCompletion, createReviewModuleServer, LocalResponsesError } from "../local-review-runtime.mjs";

if (!parentPort) throw new Error("请通过 Node Worker 启动评审任务执行器。");

const { root, databasePath, workerId, profileKey, origin, model: modelId } = workerData;
const configuredTimeoutMs = Number(process.env.AGENT_REVIEW_MODEL_TIMEOUT_MS);
const modelTimeoutMs = Number.isSafeInteger(configuredTimeoutMs) && configuredTimeoutMs >= 1 && configuredTimeoutMs <= 300_000
  ? configuredTimeoutMs : undefined;

async function loadRuntime() {
  let vite;
  try {
    vite = await createReviewModuleServer(root);
    const { ResponsesModelClient } = await vite.ssrLoadModule("/src/common/lib/ai-service/responses-client.ts");
    const manager = await vite.ssrLoadModule("/src/common/features/requirement-review/managers/review-model.manager.ts");
    const completion = createLocalResponsesCompletion(ResponsesModelClient, origin, modelId, modelTimeoutMs);
    const store = await openReviewJobStore(databasePath);
    return { store, manager, completion };
  } catch {
    await vite?.close().catch(() => {});
    throw new Error("后台评审 Worker 初始化失败。");
  }
}

const { store, manager, completion } = await loadRuntime();
const model = { provider: "openai", model: modelId, viaRelay: true };

async function executeJob({ id, title, brief, mode, checkpoint }, signal) {
  async function modelStep(stage, run, invalidMessage) {
    if (signal.aborted) return undefined;
    const attemptId = store.beginAttempt(id, workerId, stage);
    if (attemptId === undefined) return undefined;
    const started = performance.now();
    let transportError;
    let usage = null;
    const measurement = () => ({ attemptId, durationMs: Math.round(performance.now() - started), usage });

    async function complete(messages) {
      signal.throwIfAborted();
      try {
        const result = await completion(messages, signal);
        usage = result.usage ?? null;
        return result.text;
      } catch (error) {
        if (error instanceof LocalResponsesError) {
          transportError = { code: error.code, message: error.message };
          usage = error.usage ?? null;
        }
        throw error;
      }
    }

    try {
      const result = await run(complete);
      return signal.aborted ? undefined : { result, measurement: measurement() };
    } catch {
      if (!signal.aborted) {
        store.fail(id, workerId, transportError ?? { code: "invalid-output", message: invalidMessage }, measurement());
      }
      return undefined;
    }
  }

  if (mode === "self-review") {
    const attempt = await modelStep(
      "self-reviewing",
      (complete) => manager.analyzeAndSelfReviewRequirement({ title, brief }, model, "", complete),
      "模型返回的初稿或自审意见未通过校验。",
    );
    if (!attempt || signal.aborted) return;
    const { draft, issues } = attempt.result;
    store.succeed(id, workerId, {
      draft,
      analyst: model,
      addressedIssues: [],
      review: { reviewer: model, issues },
    }, attempt.measurement);
    return;
  }

  let version = checkpoint;
  if (!version) {
    const attempt = await modelStep(
      "analyzing",
      (complete) => manager.analyzeRequirement({ title, brief }, model, "", complete),
      "模型返回的初稿未通过校验。",
    );
    if (!attempt || signal.aborted) return;
    version = { draft: attempt.result, analyst: model, addressedIssues: [] };
    if (!store.saveDraftForReview(id, workerId, version, attempt.measurement)) return;
  }
  const attempt = await modelStep(
    "reviewing",
    (complete) => manager.reviewDraft(brief, version.draft, model, "", complete),
    "模型返回的独立评审意见未通过校验。",
  );
  if (!attempt || signal.aborted) return;
  store.succeed(id, workerId, { ...version, review: { reviewer: model, issues: attempt.result } }, attempt.measurement);
}

async function runJob(job) {
  const lease = new AbortController();
  const heartbeat = setInterval(() => {
    try {
      if (!store.renew(job.id, workerId)) lease.abort();
    } catch (error) {
      lease.abort(error);
    }
  }, REVIEW_JOB_LEASE_MS / 3);
  try {
    await executeJob(job, lease.signal);
  } finally {
    clearInterval(heartbeat);
  }
}

let draining = false;
async function drain() {
  if (draining) return;
  draining = true;
  try {
    for (let job = store.claimNext(workerId, profileKey); job; job = store.claimNext(workerId, profileKey)) {
      await runJob(job);
      parentPort.postMessage("processed");
    }
  } finally {
    draining = false;
  }
}

function wake() {
  void drain().catch(() => {
    queueMicrotask(() => { throw new Error("后台评审 Worker 无法执行任务。"); });
  });
}

parentPort.on("message", (message) => {
  if (message === "wake") wake();
});
parentPort.postMessage("ready");
setInterval(wake, 1000);
wake();
