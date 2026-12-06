import type {
  ChatCompletionChunk,
  ChatCompletionCreateParams,
  ChatCompletionMessageParam,
} from "openai/resources/chat/completions";
import { Stream } from "openai/streaming";

type ReasoningItem = {
  type: "reasoning";
  id: string;
  summary: { type: "summary_text"; text: string }[];
  encrypted_content?: string | null;
};

type FunctionCall = {
  type: "function_call";
  call_id: string;
  name: string;
  arguments: string;
};

type Result = {
  id: string;
  created_at: number;
  status: string;
  output: (
    | ReasoningItem
    | FunctionCall
    | {
        type: "message";
        content: (
          | { type: "output_text"; text: string }
          | { type: "refusal"; refusal: string }
        )[];
      }
  )[];
  error?: { message: string } | null;
  incomplete_details?: { reason: string } | null;
  usage?: { input_tokens: number; output_tokens: number } | null;
};

type ResponseEvent = {
  type: string;
  delta?: string;
  message?: string;
  response?: Result;
};

type ResponsesParams = Pick<ChatCompletionCreateParams, "model" | "messages" | "tools"> & {
  parallelToolCalls?: boolean;
  onUsage?: (usage: { inputTokens: number; outputTokens: number }) => void;
};

type InputItem =
  | ReasoningItem
  | FunctionCall
  | { role: "user" | "assistant" | "system" | "developer"; content: string }
  | { type: "function_call_output"; call_id: string; output: string };

/** Adapts Responses output to the chunks consumed by both Agent chat paths. */
export class ResponsesModelClient {
  private reasoningByCall = new Map<string, ReasoningItem[]>();

  constructor(
    private readonly apiKey: string,
    private readonly baseURL = "https://api.openai.com/v1",
    private readonly fetchRequest: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  private buildInput(messages: ChatCompletionMessageParam[]) {
    const instructions: string[] = [];
    const input: InputItem[] = [];
    const includedReasoning = new Set<string>();
    for (const message of messages) {
      // Both Agent entry points use text messages.
      const content = typeof message.content === "string" ? message.content : "";
      if (message.role === "tool") {
        input.push({ type: "function_call_output", call_id: message.tool_call_id, output: content });
      } else if (message.role !== "function") {
        if (!input.length && (message.role === "system" || message.role === "developer")) {
          if (content) instructions.push(content);
          continue;
        }
        if (message.role === "user" || content) input.push({ role: message.role, content });
        if (message.role !== "assistant") continue;

        for (const call of message.tool_calls ?? []) {
          for (const reasoning of this.reasoningByCall.get(call.id) ?? []) {
            if (includedReasoning.has(reasoning.id)) continue;
            input.push(reasoning);
            includedReasoning.add(reasoning.id);
          }
          input.push({ type: "function_call", call_id: call.id, ...call.function });
        }
      }
    }
    return { instructions: instructions.join("\n\n") || "根据当前对话完成用户任务。", input };
  }

  private error(message: string) {
    return new Error(message.split(this.apiKey).join("[已隐藏]"));
  }

  async *stream({ model, messages, tools, parallelToolCalls, onUsage }: ResponsesParams): AsyncGenerator<ChatCompletionChunk> {
    const controller = new AbortController();
    const response = await this.fetchRequest(this.baseURL.replace(/\/+$/, "") + "/responses", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + this.apiKey,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        ...this.buildInput(messages),
        stream: true,
        store: false,
        ...(tools?.length && {
          tools: tools.map(({ type, function: definition }) => ({
            type,
            ...definition,
            strict: false,
          })),
          parallel_tool_calls: parallelToolCalls,
          include: ["reasoning.encrypted_content"],
        }),
      }),
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      const detail = failure?.error?.message;
      throw this.error("Responses 请求失败（HTTP " + response.status + "）" + (detail ? "：" + detail : "。"));
    }

    let id = "";
    let created = 0;
    const chunk = (delta: ChatCompletionChunk.Choice.Delta): ChatCompletionChunk => ({
      id,
      created,
      model,
      object: "chat.completion.chunk",
      choices: [{ index: 0, delta, finish_reason: null }],
    });
    let result: Result | undefined;
    let sentText = false;

    if (response.headers.get("Content-Type")?.includes("text/event-stream")) {
      const events = Stream.fromSSEResponse<ResponseEvent | { event: string; data: ResponseEvent }>(response, controller);
      try {
        for await (const frame of events) {
          const event = "event" in frame ? frame.data : frame;
          const type = "event" in frame ? frame.event : frame.type;
          if (type === "response.created" && event.response) {
            id = event.response.id;
            created = event.response.created_at;
          } else if (type === "response.output_text.delta" || type === "response.refusal.delta") {
            if (event.delta) {
              sentText = true;
              yield chunk({ content: event.delta });
            }
          } else if (["response.completed", "response.failed", "response.incomplete"].includes(type)) {
            result = event.response;
            break;
          } else if (type === "error") {
            throw new Error(event.message || "Responses 返回了流式错误。");
          }
        }
      } catch (failure) {
        throw this.error(failure instanceof Error ? failure.message : "读取 Responses 失败。");
      }
    } else {
      result = await response.json() as Result;
    }

    if (!result) throw new Error("Responses 流在返回完整结果前断开，请重试。");
    if (result.status !== "completed") {
      const detail = result.error?.message ?? result.incomplete_details?.reason ?? result.status;
      throw this.error("Responses 未完成：" + detail);
    }
    id = result.id;
    created = result.created_at;
    const usage = result.usage;
    if (onUsage && usage && Number.isSafeInteger(usage.input_tokens) && usage.input_tokens >= 0 &&
      Number.isSafeInteger(usage.output_tokens) && usage.output_tokens >= 0) {
      onUsage({ inputTokens: usage.input_tokens, outputTokens: usage.output_tokens });
    }

    const reasoning = result.output.filter((item): item is ReasoningItem =>
      item.type === "reasoning" && !!item.encrypted_content
    );
    let toolIndex = 0;
    for (const item of result.output) {
      if (item.type === "function_call") {
        if (reasoning.length) this.reasoningByCall.set(item.call_id, reasoning);
        yield chunk({
          tool_calls: [{
            index: toolIndex++,
            type: "function",
            id: item.call_id,
            function: { name: item.name, arguments: item.arguments },
          }],
        });
      } else if (item.type === "message" && !sentText) {
        for (const part of item.content) {
          yield chunk({ content: part.type === "output_text" ? part.text : part.refusal });
        }
      }
    }
  }
}
