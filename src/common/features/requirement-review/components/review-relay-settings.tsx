import { useState } from "react";
import { Network } from "lucide-react";
import { Button } from "@/common/components/ui/button";
import { Input } from "@/common/components/ui/input";
import {
  DEFAULT_AGENT_RELAY_MODEL,
  getAgentRelayEndpoint,
  useAgentRelayStore,
  type AgentRelayProtocol,
} from "@/core/stores/agent-relay.store";
import { LOCAL_AGENT_RELAY_KEY } from "@/core/config/local-agent-relay";

export function ReviewRelaySettings({ disabled }: { disabled: boolean }) {
  const { settings, apiKey, enable, disable } = useAgentRelayStore();
  const [baseUrl, setBaseUrl] = useState(settings ? getAgentRelayEndpoint(settings) : "");
  const [protocol, setProtocol] = useState<AgentRelayProtocol>(
    settings ? settings.protocol ?? "chat-completions" : "responses"
  );
  const [model, setModel] = useState(settings?.model ?? DEFAULT_AGENT_RELAY_MODEL);
  const [key, setKey] = useState(apiKey);
  const [error, setError] = useState("");

  return (
    <details open className="rounded-xl border border-slate-200 bg-white">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-4 py-3 font-medium text-slate-800">
        <Network className="size-4 text-emerald-700" aria-hidden="true" />
        统一中转站
        {settings && (
          <span role="status" className="text-xs text-emerald-800 [overflow-wrap:anywhere]">
            {apiKey ? "已启用 · " + settings.model : "已启用 · 待输入 API Key"}
          </span>
        )}
      </summary>
      <form
        className="border-t border-slate-100 px-4 py-4"
        onSubmit={(event) => {
          event.preventDefault();
          setError("");
          try {
            enable({ baseUrl, model, protocol }, key);
            const current = useAgentRelayStore.getState().settings;
            if (current) setBaseUrl(getAgentRelayEndpoint(current));
          } catch (failure) {
            setError(failure instanceof TypeError ? "请输入有效的中转站 Base URL。" : (failure as Error).message);
          }
        }}
      >
        <fieldset disabled={disabled} className="space-y-3">
          <label className="grid gap-1 text-sm font-medium text-slate-700">
            中转站接口
            <select
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              value={protocol}
              onChange={(event) => setProtocol(event.target.value as AgentRelayProtocol)}
            >
              <option value="responses">Responses</option>
              <option value="chat-completions">Chat Completions</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium text-slate-700">
            中转站 Base URL
            <Input required type="url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://你的中转站/v1" />
          </label>
          <label className="grid gap-1 text-sm font-medium text-slate-700">
            中转站模型 ID
            <Input required value={model} onChange={(event) => setModel(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm font-medium text-slate-700">
            中转站 API Key
            <Input required type="password" autoComplete="off" spellCheck={false} value={key} onChange={(event) => setKey(event.target.value)} placeholder="粘贴中转站 API Key" />
          </label>
          <p className="text-xs leading-5 text-slate-500">
            {apiKey === LOCAL_AGENT_RELAY_KEY
              ? "评审、专家讨论及单聊共用本机保存的中转配置，刷新后无需重新输入密钥。"
              : "评审、专家讨论及单聊共用此设置。请求直接发送给中转站，API Key 在刷新后需要重新输入。"}
          </p>
          {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="outline" size="sm">{settings ? "保存中转站" : "启用中转站"}</Button>
            {settings && (
              <Button type="button" variant="ghost" size="sm" onClick={() => {
                disable();
                setKey("");
                setError("");
              }}>关闭中转站</Button>
            )}
          </div>
        </fieldset>
      </form>
    </details>
  );
}
