jest.mock("@/core/config/local-agent-relay", () => ({
  LOCAL_AGENT_RELAY_KEY: "local-server",
  localAgentRelay: {
    baseUrl: "https://relay.example",
    model: "gpt-6.1-sol",
    protocol: "responses",
  },
}));

import {
  getAgentRelayConnection,
  getAgentRelayEndpoint,
  useAgentRelayStore,
} from "../agent-relay.store";

beforeEach(() => {
  localStorage.clear();
  useAgentRelayStore.setState({ settings: null, apiKey: "" });
});

test("saving a root Responses endpoint again preserves its path", () => {
  const enable = useAgentRelayStore.getState().enable;
  enable({ baseUrl: "https://relay.example/responses", model: "gpt-6.1-sol", protocol: "responses" }, "local-server");
  const first = useAgentRelayStore.getState().settings!;
  enable({ ...first, baseUrl: getAgentRelayEndpoint(first), protocol: "responses" }, "local-server");

  expect(useAgentRelayStore.getState().settings?.baseUrl).toBe("https://relay.example");
  expect(getAgentRelayConnection()).toMatchObject({
    baseUrl: window.location.origin + "/api/agent-relay",
    model: "gpt-6.1-sol",
    apiKey: "local-server",
  });
});

test("a direct provider keeps its v1 path and never persists its key", () => {
  useAgentRelayStore.getState().enable({
    baseUrl: "https://other.example/v1/responses",
    model: "other-model",
    protocol: "responses",
  }, "test-secret");

  expect(getAgentRelayConnection()?.baseUrl).toBe("https://other.example/v1");
  expect(getAgentRelayEndpoint(useAgentRelayStore.getState().settings!)).toBe("https://other.example/v1/responses");
  expect(localStorage.getItem("agent-model-relay")).not.toContain("test-secret");
});

test("the server placeholder cannot be used for a different upstream", () => {
  expect(() => useAgentRelayStore.getState().enable({
    baseUrl: "https://other.example/responses",
    model: "gpt-6.1-sol",
    protocol: "responses",
  }, "local-server")).toThrow("请填写该站的 API Key");
});

test("refresh restores the local connection without a saved plaintext key", async () => {
  localStorage.setItem("agent-model-relay", JSON.stringify({
    state: { settings: { baseUrl: "https://old.example/v1", model: "old-model", protocol: "responses" } },
    version: 0,
  }));
  await useAgentRelayStore.persist.rehydrate();

  expect(getAgentRelayConnection()).toMatchObject({
    baseUrl: window.location.origin + "/api/agent-relay",
    model: "gpt-6.1-sol",
    apiKey: "local-server",
  });
  useAgentRelayStore.getState().disable();
  expect(getAgentRelayConnection()).toBeNull();
});
