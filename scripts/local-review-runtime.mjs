import { join } from "node:path";
import { createServer } from "vite";

export class LocalResponsesError extends Error {
  constructor(code, message, usage) {
    super(message);
    this.code = code;
    this.usage = usage;
  }
}

export function createReviewModuleServer(root) {
  return createServer({
    configFile: false,
    envFile: false,
    envPrefix: "REVIEW_RUNTIME_",
    root,
    resolve: { alias: { "@": join(root, "src") } },
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
}

export function createLocalResponsesCompletion(ResponsesModelClient, origin, model, timeoutMs = 90_000) {
  const url = new URL(origin);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.origin !== origin) {
    throw new LocalResponsesError("connection", "本机中转地址无效。");
  }

  const endpoint = origin + "/api/agent-relay/responses";
  return async (messages, leaseSignal) => {
    const deadline = AbortSignal.timeout(timeoutMs);
    const client = new ResponsesModelClient("local-server", origin + "/api/agent-relay", async (input, init) => {
      if (input !== endpoint) throw new LocalResponsesError("connection", "本机中转请求路径错误。");
      const headers = new Headers(init.headers);
      headers.set("Origin", origin);
      const signals = [deadline];
      if (init.signal) signals.push(init.signal);
      if (leaseSignal) signals.push(leaseSignal);
      const signal = AbortSignal.any(signals);
      const response = await fetch(endpoint, { ...init, headers, signal, redirect: "error" }).catch(() => {
        if (deadline.aborted) throw new LocalResponsesError("timeout", "本机中转请求超时。");
        throw new LocalResponsesError("connection", "无法连接本机中转。");
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new LocalResponsesError("http", `本机中转请求失败（HTTP ${response.status}）。`);
      }
      return response;
    });
    let text = "";
    let usage;
    try {
      for await (const chunk of client.stream({ model, messages, onUsage: (value) => { usage = value; } })) {
        text += chunk.choices[0]?.delta.content ?? "";
      }
    } catch (error) {
      if (error instanceof LocalResponsesError) throw error;
      if (deadline.aborted) throw new LocalResponsesError("timeout", "本机中转响应超时。", usage);
      throw new LocalResponsesError("response", "本机中转响应未完成或无法解析。", usage);
    }
    return { text, usage };
  };
}
