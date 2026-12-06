import { Input } from "@/common/components/ui/input";
import { KeyRound } from "lucide-react";
import { SupportedAIProvider } from "@/common/types/ai";
import {
  REVIEW_PROVIDERS, REVIEW_ROLES, type ReviewModel, type ReviewProvider, type ReviewRole,
} from "../types";

interface Props {
  models: Record<ReviewRole, ReviewModel>;
  keys: Partial<Record<ReviewProvider, string>>;
  disabled: boolean;
  onModelChange: (role: ReviewRole, model: ReviewModel) => void;
  onKeyChange: (provider: ReviewProvider, key: string) => void;
}

const providers = [SupportedAIProvider.DEEPSEEK, SupportedAIProvider.OPENAI] as const;
const roles = ["analyst", "reviewer"] as const;

export function ReviewModelSettings({ models, keys, disabled, onModelChange, onKeyChange }: Props) {
  return (
    <details className="rounded-xl border border-slate-200 bg-white" open>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-medium text-slate-800">
        <KeyRound className="size-4 text-emerald-700" aria-hidden="true" />
        角色与模型
      </summary>
      <fieldset disabled={disabled} className="space-y-4 border-t border-slate-100 px-4 py-4">
        {roles.map((role) => (
          <div key={role} className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <label className="grid gap-1 text-sm font-medium text-slate-700">
              {REVIEW_ROLES[role]}供应商
              <select
                value={models[role].provider}
                onChange={(event) => {
                  const provider = providers.find((option) => option === event.target.value);
                  if (provider) onModelChange(role, { provider, model: REVIEW_PROVIDERS[provider].model });
                }}
                className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm"
              >
                {providers.map((provider) => (
                  <option key={provider} value={provider}>{REVIEW_PROVIDERS[provider].label}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium text-slate-700">
              {REVIEW_ROLES[role]}模型 ID
              <Input
                value={models[role].model}
                onChange={(event) => onModelChange(role, { ...models[role], model: event.target.value })}
                className="border-slate-300"
              />
            </label>
          </div>
        ))}
        <div className="grid gap-3 sm:grid-cols-2">
          {providers.filter((provider) => roles.some((role) => models[role].provider === provider)).map((provider) => (
            <label key={provider} className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">
              {REVIEW_PROVIDERS[provider].label} API Key
              <Input
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={keys[provider] ?? ""}
                onChange={(event) => onKeyChange(provider, event.target.value)}
                placeholder="粘贴 API Key"
                className="border-slate-300"
              />
            </label>
          ))}
        </div>
        <p className="text-xs leading-5 text-slate-500">Key 只在当前页面内存中使用。点击评审后，当前步骤的需求和结果会发送给所选模型供应商。</p>
      </fieldset>
    </details>
  );
}
