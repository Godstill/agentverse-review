import { Agent as HttpAgent } from "node:http";
import { Agent as HttpsAgent } from "node:https";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin, type PreviewServer, type ProxyOptions, type ViteDevServer } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import minimist from "minimist";
import tailwindcss from "@tailwindcss/vite";
import { localReviewJobsPlugin } from "./server/review-jobs/plugin.ts";

const args = minimist(process.argv.slice(2));
const relayBaseUrl = process.env.VITE_LOCAL_AGENT_RELAY_BASE_URL;
const relayKey = process.env.AGENT_RELAY_API_KEY;
const relayModel = process.env.VITE_LOCAL_AGENT_RELAY_MODEL;
const relayProtocol = process.env.VITE_LOCAL_AGENT_RELAY_PROTOCOL;
const relayEnabled = Boolean(relayBaseUrl && relayKey && relayModel && relayProtocol);
const reviewJobsEnabled = relayEnabled && relayProtocol === "responses" && Number(process.versions.node.split(".")[0]) >= 24;
const relayPrefix = "/api/agent-relay";

function guardLocalRelay(server: ViteDevServer | PreviewServer) {
  server.middlewares.use((request, response, next) => {
    if (!request.url?.startsWith(relayPrefix)) return next();
    const host = request.headers.host ?? "";
    if (!/^127\.0\.0\.1(?::\d+)?$/.test(host) || request.headers.origin !== "http://" + host) {
      response.writeHead(403).end("Local same-origin requests only.");
    } else if (request.method !== "POST") {
      response.writeHead(405, { Allow: "POST" }).end("POST required.");
    } else if (![relayPrefix + "/responses", relayPrefix + "/chat/completions"].includes(request.url)) {
      response.writeHead(404).end("Unknown relay endpoint.");
    } else {
      next();
    }
  });
}

const relayGuard: Plugin = {
  name: "local-agent-relay",
  configureServer: guardLocalRelay,
  configurePreviewServer: guardLocalRelay,
};
const relayAgentOptions = { keepAlive: false, proxyEnv: process.env };
const relayProxy: Record<string, ProxyOptions> | undefined = relayEnabled && relayBaseUrl ? {
  [relayPrefix]: {
    target: relayBaseUrl,
    changeOrigin: true,
    rewrite: (path: string) => path.slice(relayPrefix.length),
    headers: { Authorization: "Bearer " + relayKey },
    agent: new URL(relayBaseUrl).protocol === "https:"
      ? new HttpsAgent(relayAgentOptions)
      : new HttpAgent(relayAgentOptions),
    configure(proxy) {
      proxy.on("proxyReq", (upstream, _request, downstream) => {
        // Vite handles disconnects after upstream headers via its proxyRes handler.
        const stopWaiting = () => {
          if (!downstream.writableEnded) upstream.destroy();
        };
        if (downstream.destroyed) stopWaiting();
        else downstream.once("close", stopWaiting);
        upstream.once("response", () => downstream.off("close", stopWaiting));
      });
    },
  },
} : undefined;

export default defineConfig({
  base: args["baseUri"] || "/",
  plugins: [
    ...(relayEnabled ? [relayGuard] : []),
    ...(reviewJobsEnabled && relayModel && relayBaseUrl ? [localReviewJobsPlugin(relayModel, relayBaseUrl)] : []),
    react({
      babel: {
        plugins: [
          // ["@babel/plugin-proposal-decorators", { legacy: true }],
          // ["@babel/plugin-proposal-class-properties", { loose: true }],
        ],
      },
    }),
    tailwindcss(),
    tsconfigPaths(),
  ],
  server: { host: "127.0.0.1", proxy: relayProxy },
  preview: { host: "127.0.0.1", proxy: relayProxy },
  build: {
    minify: true,
  },
});
