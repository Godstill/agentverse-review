import { create } from "zustand";
import { persist } from "zustand/middleware";
import { LOCAL_AGENT_RELAY_KEY, localAgentRelay } from "@/core/config/local-agent-relay";

export const DEFAULT_AGENT_RELAY_MODEL = "gpt-6.1-sol";
export type AgentRelayProtocol = "responses" | "chat-completions";

export interface AgentRelaySettings {
  baseUrl: string;
  model: string;
  protocol?: AgentRelayProtocol;
}

export function getAgentRelayEndpoint(settings: AgentRelaySettings) {
  return settings.baseUrl + (settings.protocol === "responses" ? "/responses" : "/chat/completions");
}

function isLocalRelay(settings: AgentRelaySettings) {
  return localAgentRelay?.baseUrl === settings.baseUrl
    && localAgentRelay.protocol === settings.protocol;
}

interface AgentRelayState {
  settings: AgentRelaySettings | null;
  apiKey: string;
  enable: (settings: Required<AgentRelaySettings>, apiKey: string) => void;
  disable: () => void;
}

export const useAgentRelayStore = create<AgentRelayState>()(persist(
  (set) => ({
    settings: localAgentRelay,
    apiKey: localAgentRelay ? LOCAL_AGENT_RELAY_KEY : "",
    enable({ baseUrl, model, protocol }, apiKey) {
      const url = new URL(baseUrl.trim());
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw new Error("请填写 HTTP 或 HTTPS 的 Base URL，地址里不要包含账号、密钥或查询参数。");
      }
      const path = url.pathname.replace(/\/+$/, "");
      const endpoint = path.match(/\/(?:responses|chat\/completions)$/)?.[0];
      if (endpoint && endpoint !== (protocol === "responses" ? "/responses" : "/chat/completions")) {
        throw new Error("地址中的 API 路径与所选接口不一致，请检查两项设置。");
      }
      url.pathname = endpoint ? path.slice(0, -endpoint.length) : path || "/v1";
      if (!model.trim() || !apiKey.trim()) {
        throw new Error("请填写中转站的模型 ID 和 API Key。");
      }
      const settings = { baseUrl: url.href.replace(/\/$/, ""), model: model.trim(), protocol };
      if (apiKey.trim() === LOCAL_AGENT_RELAY_KEY && !isLocalRelay(settings)) {
        throw new Error("切换中转站地址或接口时，请填写该站的 API Key。");
      }
      set({
        settings,
        apiKey: apiKey.trim(),
      });
    },
    disable: () => set({ settings: null, apiKey: "" }),
  }),
  {
    name: "agent-model-relay",
    partialize: ({ settings }) => ({ settings }),
    merge: (persisted, current) => ({
      ...current,
      ...(persisted as Partial<AgentRelayState>),
      ...(localAgentRelay && { settings: localAgentRelay, apiKey: LOCAL_AGENT_RELAY_KEY }),
    }),
  },
));

export function getAgentRelayConnection() {
  const { settings, apiKey } = useAgentRelayStore.getState();
  if (!settings) return null;
  if (!apiKey) throw new Error("中转站已启用，请回到需求评审台的「统一中转站」填入 API Key。");
  if (apiKey === LOCAL_AGENT_RELAY_KEY && isLocalRelay(settings)) {
    return {
      ...settings,
      baseUrl: window.location.origin + "/api/agent-relay",
      protocol: settings.protocol ?? "responses",
      apiKey,
    };
  }
  return { ...settings, protocol: settings.protocol ?? "chat-completions", apiKey };
}
