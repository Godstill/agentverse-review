import type { AgentRelayProtocol } from "@/core/stores/agent-relay.store";

const baseUrl = import.meta.env.VITE_LOCAL_AGENT_RELAY_BASE_URL as string | undefined;

export const LOCAL_AGENT_RELAY_KEY = "local-server";
export const localAgentRelay = baseUrl ? {
  baseUrl,
  model: import.meta.env.VITE_LOCAL_AGENT_RELAY_MODEL as string,
  protocol: import.meta.env.VITE_LOCAL_AGENT_RELAY_PROTOCOL as AgentRelayProtocol,
} : null;
