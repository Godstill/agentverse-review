import {
  INITIAL_REVIEW_JOBS_PATH,
  type InitialReviewJob,
  type InitialReviewJobAttempt,
  type InitialReviewJobAttemptReport,
  type InitialReviewJobInput,
  type InitialReviewJobStage,
} from "./initial-review-job-contract";
import { readReviewVersion } from "./review-backup";

export class InitialReviewJobRequestError extends Error {
  constructor(message: string, readonly retryable = false) {
    super(message);
  }
}

async function fetchJob(path: string, options?: RequestInit): Promise<Response> {
  try {
    return await fetch(path, { ...options, cache: "no-store", mode: "same-origin", redirect: "error" });
  } catch {
    throw new InitialReviewJobRequestError("无法连接本机评审服务，请检查评审台是否正在运行。", true);
  }
}

function isReviewJobStage(stage: unknown): stage is InitialReviewJobStage {
  return stage === "analyzing" || stage === "self-reviewing" || stage === "reviewing";
}

async function readJob(response: Response, expectedId?: string): Promise<InitialReviewJob> {
  try {
    const data: unknown = await response.json();
    if (data && typeof data === "object") {
      const { id, status, stage, version, error } = data as Record<string, unknown>;
      if (typeof id === "string" && id && (!expectedId || id === expectedId)) {
        if (status === "queued" || status === "cancelled") return { id, status };
        if (status === "running" && isReviewJobStage(stage)) {
          return { id, status, stage };
        }
        if (status === "failed" && typeof error === "string" && error) return { id, status, error };
        if (status === "succeeded") {
          const draftVersion = readReviewVersion(version);
          if (draftVersion.review) return { id, status, version: draftVersion };
        }
      }
    }
  } catch {
    // Invalid or incomplete responses cannot be applied to the workspace.
  }
  throw new InitialReviewJobRequestError("本机评审服务返回了无效的任务结果。");
}

export async function submitInitialReviewJob(input: InitialReviewJobInput, idempotencyKey: string): Promise<InitialReviewJob | undefined> {
  const response = await fetchJob(INITIAL_REVIEW_JOBS_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(input),
  });
  if (response.status === 404) return undefined;
  if (response.status === 413) throw new Error("需求内容超过本机评审任务的大小限制。");
  if (response.status === 409) throw new Error("此提交已关联其他需求或中转配置，请检查原评审任务。");
  if (response.status !== 202) throw new Error("无法创建后台评审任务，请检查本机评审服务。");
  return readJob(response);
}

export async function retryInitialReviewJob(id: string): Promise<InitialReviewJob> {
  const response = await fetchJob(`${INITIAL_REVIEW_JOBS_PATH}/${encodeURIComponent(id)}/retry`, { method: "POST" });
  if (response.status === 404) throw new Error("无法重试该后台任务，请核对本机评审服务和任务 ID。");
  if (response.status === 409) throw new Error("请使用接受此任务时的中转配置重试。");
  if (response.status !== 202) throw new Error("暂时无法重试后台评审任务。");
  return readJob(response, id);
}

export async function cancelInitialReviewJob(id: string): Promise<InitialReviewJob> {
  const request = new AbortController();
  const timeout = setTimeout(() => request.abort(), 10_000);
  try {
    const response = await fetchJob(`${INITIAL_REVIEW_JOBS_PATH}/${encodeURIComponent(id)}/cancel`, {
      method: "POST", signal: request.signal,
    });
    if (response.status === 404) throw new Error("本机评审服务未找到要停止的任务。");
    if (response.status !== 200) throw new Error("暂时无法停止后台评审，请重试。");
    return await readJob(response, id);
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchInitialReviewJob(id: string, signal: AbortSignal): Promise<InitialReviewJob> {
  const response = await fetchJob(`${INITIAL_REVIEW_JOBS_PATH}/${encodeURIComponent(id)}`, { signal });
  if (response.status === 404) throw new InitialReviewJobRequestError("本机评审服务未找到该任务，请核对启动实例和任务 ID。");
  if (!response.ok) {
    throw new InitialReviewJobRequestError("暂时无法查询后台评审任务。", response.status >= 500 || response.status === 429);
  }
  return readJob(response, id);
}

function isNonnegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isAttemptRecord(value: unknown): value is InitialReviewJobAttempt {
  if (!value || typeof value !== "object") return false;
  const { id, stage, status, startedAt, finishedAt, durationMs, usage, error } = value as Partial<InitialReviewJobAttempt>;
  return isNonnegativeInteger(id) && id > 0 && isReviewJobStage(stage) &&
    (status === "running" || status === "succeeded" || status === "failed" || status === "interrupted") &&
    isNonnegativeInteger(startedAt) && Number.isFinite(new Date(startedAt).getTime()) &&
    (finishedAt === null || isNonnegativeInteger(finishedAt)) &&
    (durationMs === null || isNonnegativeInteger(durationMs)) &&
    (usage === null || (!!usage && isNonnegativeInteger(usage.inputTokens) && isNonnegativeInteger(usage.outputTokens))) &&
    (error === null || (!!error && typeof error.message === "string" &&
      ["timeout", "http", "connection", "response", "invalid-output", "interrupted"].includes(error.code)));
}

export async function fetchInitialReviewJobAttempts(id: string, signal: AbortSignal): Promise<InitialReviewJobAttemptReport> {
  const response = await fetchJob(`${INITIAL_REVIEW_JOBS_PATH}/${encodeURIComponent(id)}/attempts`, { signal });
  if (response.status === 404) throw new InitialReviewJobRequestError("未找到该后台任务的执行记录。");
  if (!response.ok) throw new InitialReviewJobRequestError("暂时无法读取后台执行记录，请重试。");

  const data: unknown = await response.json().catch(() => null);
  if (data && typeof data === "object") {
    const { jobId, attempts } = data as Record<string, unknown>;
    if (jobId === id && Array.isArray(attempts) && attempts.every(isAttemptRecord)) {
      return { jobId, attempts };
    }
  }
  throw new InitialReviewJobRequestError("本机评审服务返回了无效的执行记录。");
}
