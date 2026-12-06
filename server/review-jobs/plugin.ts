import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { Worker } from "node:worker_threads";
import type { Plugin, PreviewServer, ViteDevServer } from "vite";
import {
  INITIAL_REVIEW_JOBS_PATH,
  type InitialReviewJobInput,
} from "../../src/common/features/requirement-review/services/initial-review-job-contract.ts";
import { openReviewJobStore, ReviewJobConflictError } from "./store.ts";

const MAX_BODY_BYTES = 512 * 1024;
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const WORKER_RESTART_DELAY_MS = 1_000;
const WORKER_FAILURE_COOLDOWN_MS = 5_000;

class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(body));
}

async function readInput(request: IncomingMessage): Promise<InitialReviewJobInput> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] ?? "")) {
    throw new RequestError(415, "评审任务需要 JSON 请求体。");
  }
  if (Number(request.headers["content-length"]) > MAX_BODY_BYTES) {
    request.resume();
    throw new RequestError(413, "评审任务请求体超过 512 KiB。");
  }

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > MAX_BODY_BYTES) {
      request.resume();
      throw new RequestError(413, "评审任务请求体超过 512 KiB。");
    }
    chunks.push(bytes);
  }

  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RequestError(400, "评审任务 JSON 格式有误。");
  }
  if (!body || typeof body !== "object" || Object.keys(body).length !== 3) {
    throw new RequestError(400, "请提交需求标题、需求原文和评审方式。");
  }
  const { title, brief, mode } = body as Record<string, unknown>;
  if (typeof title !== "string" || !title.trim() || typeof brief !== "string" || !brief.trim() ||
    (mode !== "independent" && mode !== "self-review")) {
    throw new RequestError(400, "请提交需求标题、需求原文和评审方式。");
  }
  return { title: title.trim(), brief: brief.trim(), mode };
}

type LocalViteServer = ViteDevServer | PreviewServer;
type JobStore = Awaited<ReturnType<typeof openReviewJobStore>>;
type ActiveWorker = { id: string; worker: Worker; ready: boolean };

function serverOrigin(server: LocalViteServer): string {
  const address = server.httpServer?.address();
  if (!address || typeof address === "string") throw new RequestError(503, "本机评审任务服务暂不可用。");
  return new URL(`http://127.0.0.1:${address.port}`).origin;
}

function validateLocalOrigin(request: IncomingMessage, origin: string): void {
  const host = request.headers.host;
  const remote = request.socket.remoteAddress;
  const requestedOrigin = request.headers.origin;
  const fetchSite = request.headers["sec-fetch-site"];
  if ((remote !== "127.0.0.1" && remote !== "::ffff:127.0.0.1") ||
    (origin !== "http://" + host && !(origin === "http://127.0.0.1" && host === "127.0.0.1:80")) ||
    (requestedOrigin !== undefined && requestedOrigin !== origin) ||
    (request.method === "POST" && requestedOrigin !== origin) ||
    (fetchSite !== undefined && fetchSite !== "same-origin" && fetchSite !== "none")) {
    throw new RequestError(403, "评审任务仅接受本机同源请求。");
  }
}

function readIdempotencyKey(request: IncomingMessage): string | undefined {
  const key = request.headers["idempotency-key"];
  if (key === undefined) return undefined;
  if (typeof key !== "string" || !/^[a-zA-Z0-9._~-]{1,128}$/.test(key)) {
    throw new RequestError(400, "幂等键须由 1 到 128 个字母、数字或 . _ ~ - 组成。");
  }
  return key;
}

export function localReviewJobsPlugin(model: string, relayBaseUrl: string): Plugin {
  const localData = process.env.LOCALAPPDATA;
  const defaultDirectory = localData ? join(localData, "AgentVerseReview") : join(homedir(), ".agentverse-review");
  const databasePath = resolve(process.env.AGENT_REVIEW_JOBS_DB || join(defaultDirectory, "review-jobs.sqlite"));
  const relay = new URL(relayBaseUrl);
  const profileKey = createHash("sha256").update(JSON.stringify([
    relay.origin, relay.pathname.replace(/\/+$/, ""), model,
  ])).digest("hex");

  function configure(server: LocalViteServer): void {
    let active: ActiveWorker | undefined;
    let store: Promise<JobStore> | undefined;
    let closing = false;
    let restartTimer: ReturnType<typeof setTimeout> | undefined;
    let automaticRestartAvailable = true;
    let nextStartAt = 0;

    function getStore(): Promise<JobStore> {
      store ??= openReviewJobStore(databasePath).catch((error) => {
        store = undefined;
        throw error;
      });
      return store;
    }

    function wakeWorker(jobs: JobStore, origin: string, notify = true): void {
      if (closing) return;
      if (active) {
        if (notify) active.worker.postMessage("wake");
        return;
      }
      if (restartTimer || !jobs.hasPending(profileKey)) return;
      if (Date.now() < nextStartAt) throw new RequestError(503, "本机评审执行器暂不可用，稍后可继续查询原任务。");
      const id = randomUUID();
      const root = server.config.root;
      const worker = new Worker(join(root, "scripts", "review-jobs", "worker.mjs"), {
        execArgv: [],
        workerData: { root, databasePath, workerId: id, profileKey, origin, model },
      });
      const running = { id, worker, ready: false };
      active = running;
      worker.on("message", (message: unknown) => {
        if (message === "ready") running.ready = true;
        if (message === "processed") automaticRestartAvailable = true;
      });
      worker.on("error", () => server.config.logger.error("本机评审执行器异常停止。"));
      worker.once("exit", () => {
        if (active?.id === id) active = undefined;
        if (closing) return;
        try {
          jobs.releaseWorker(id);
        } catch {
          server.config.logger.error("无法释放本机评审执行器持有的任务。");
        }
        if (!running.ready || !automaticRestartAvailable) {
          nextStartAt = Date.now() + WORKER_FAILURE_COOLDOWN_MS;
          return;
        }
        automaticRestartAvailable = false;
        restartTimer = setTimeout(() => {
          restartTimer = undefined;
          try {
            wakeWorker(jobs, origin);
          } catch {
            nextStartAt = Date.now() + WORKER_FAILURE_COOLDOWN_MS;
            server.config.logger.error("无法重启本机评审执行器。");
          }
        }, WORKER_RESTART_DELAY_MS);
      });
    }

    async function resumePendingJobs(): Promise<void> {
      try {
        const origin = serverOrigin(server);
        wakeWorker(await getStore(), origin);
      } catch {
        server.config.logger.error("无法启动本机评审任务恢复。");
      }
    }
    if (server.httpServer?.listening) void resumePendingJobs();
    else server.httpServer?.once("listening", () => { void resumePendingJobs(); });

    server.httpServer?.once("close", () => {
      closing = true;
      clearTimeout(restartTimer);
      const current = active;
      active = undefined;
      void store?.then(async (jobs) => {
        try {
          if (current) {
            await current.worker.terminate();
            jobs.releaseWorker(current.id);
          }
        } finally {
          jobs.close();
        }
      }).catch(() => server.config.logger.error("无法正常关闭本机评审执行器。"));
    });

    function acceptJob(jobs: JobStore, origin: string, response: ServerResponse, job: ReturnType<JobStore["enqueue"]>): void {
      sendJson(response, 202, job);
      if (job.status === "queued" || job.status === "running") {
        try {
          wakeWorker(jobs, origin);
        } catch {
          // A durable task ID has already been returned. A later query can wake the worker.
        }
      }
    }

    async function handle(request: IncomingMessage, response: ServerResponse, path: string): Promise<void> {
      try {
        const origin = serverOrigin(server);
        validateLocalOrigin(request, origin);
        if (closing) throw new RequestError(503, "本机评审任务服务正在关闭。");
        if (path === INITIAL_REVIEW_JOBS_PATH) {
          if (request.method !== "POST") {
            response.setHeader("Allow", "POST");
            throw new RequestError(405, "请用 POST 提交评审任务。");
          }
          const key = readIdempotencyKey(request);
          const input = await readInput(request);
          const jobs = await getStore();
          if (closing) throw new RequestError(503, "本机评审任务服务正在关闭。");
          acceptJob(jobs, origin, response, jobs.enqueue(input, profileKey, key));
          return;
        }

        const [id, action, extra] = path.slice(INITIAL_REVIEW_JOBS_PATH.length + 1).split("/");
        if (!JOB_ID.test(id) || (action !== undefined && action !== "retry" && action !== "attempts" && action !== "cancel") || extra !== undefined) {
          throw new RequestError(404, "未查询到这条评审任务。");
        }
        const method = action === "retry" || action === "cancel" ? "POST" : "GET";
        if (request.method !== method) {
          response.setHeader("Allow", method);
          const description = action === "cancel" ? "停止" : action === "retry" ? "重试" : "查询";
          throw new RequestError(405, `请用 ${method} ${description}评审任务。`);
        }
        const jobs = await getStore();
        if (closing) throw new RequestError(503, "本机评审任务服务正在关闭。");
        if (action === "attempts") {
          const attempts = jobs.attempts(id);
          if (!attempts) throw new RequestError(404, "未查询到这条评审任务。");
          sendJson(response, 200, { jobId: id, attempts });
          return;
        }
        if (action === "cancel") {
          const job = jobs.cancel(id);
          if (!job) throw new RequestError(404, "未查询到这条评审任务。");
          sendJson(response, 200, job);
          return;
        }
        const job = action === "retry" ? jobs.retry(id, profileKey) : jobs.get(id);
        if (!job) throw new RequestError(404, "未查询到这条评审任务。");
        if (action === "retry") {
          acceptJob(jobs, origin, response, job);
          return;
        }
        if (job.status === "queued" || job.status === "running") wakeWorker(jobs, origin, false);
        sendJson(response, 200, job);
      } catch (error) {
        if (error instanceof RequestError) {
          sendJson(response, error.status, { error: error.message });
        } else if (error instanceof ReviewJobConflictError) {
          sendJson(response, 409, { error: error.message });
        } else {
          sendJson(response, 503, { error: "本机评审任务服务暂不可用。" });
        }
      }
    }

    server.middlewares.use((request, response, next) => {
      const path = request.url?.split("?", 1)[0] ?? "";
      if (path !== INITIAL_REVIEW_JOBS_PATH && !path.startsWith(INITIAL_REVIEW_JOBS_PATH + "/")) return next();
      void handle(request, response, path);
    });
  }

  return {
    name: "local-review-jobs",
    configureServer: configure,
    configurePreviewServer: configure,
  };
}
