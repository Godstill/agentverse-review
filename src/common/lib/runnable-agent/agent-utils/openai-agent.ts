import {
  EventType,
  Message,
  Tool,
  type Context,
  type RunAgentInput,
  type ToolCall,
} from "@ag-ui/core";
import { EventEncoder } from "@ag-ui/encoder";
import OpenAI from "openai";
import { ResponsesModelClient } from "@/common/lib/ai-service/responses-client";
import { getAgentRelayConnection } from "@/core/stores/agent-relay.store";
import { TextMessageHandler } from "./handlers/text-message.handler";
import { ToolCallHandler } from "./handlers/tool-call.handler";
import { StreamProcessor } from "./stream-processor";
import { EventData } from "./types";

export interface AgentConfig {
  apiKey: string;
  model: string;
  temperature?: number;
  maxTokens?: number;
  baseURL?: string;
}

export interface OpenAIAgentOptions {
  apiKey: string;
  baseURL: string;
  model: string;
}

export class OpenAIAgent {
  private responses?: {
    connection: NonNullable<ReturnType<typeof getAgentRelayConnection>>;
    client: ResponsesModelClient;
  };

  constructor(private config: AgentConfig) {}

  private convertToolsToOpenAIFormat(tools: Tool[]) {
    return tools.map((tool) => ({
      type: "function" as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
  }

  private convertMessagesToOpenAIFormat(
    messages: Message[]
  ): OpenAI.Chat.ChatCompletionMessageParam[] {
    return messages.map((message) => {
      if (message.role === "tool" && "toolCallId" in message) {
        return {
          role: message.role,
          content: message.content,
          tool_call_id: message.toolCallId,
        };
      }
      if (
        message.role === "developer" ||
        message.role === "system" ||
        message.role === "user"
      ) {
        return {
          role: message.role,
          content: message.content,
        };
      }
      return {
        role: message.role,
        content: message.content,
        tool_calls:
          "toolCalls" in message
            ? message.toolCalls?.map((toolCall: ToolCall) => ({
                id: toolCall.id,
                type: "function" as const,
                function: {
                  name: toolCall.function.name,
                  arguments: toolCall.function.arguments,
                },
              }))
            : undefined,
      };
    });
  }

  private addContextToMessages(
    messages: OpenAI.Chat.ChatCompletionMessageParam[],
    context: Context[]
  ) {
    const contextMessage = {
      role: "system" as const,
      content: context
        .map((ctx) => `${ctx.description}: ${ctx.value}`)
        .join("\n"),
    };
    return [contextMessage, ...messages];
  }

  async *run(
    inputData: RunAgentInput,
    acceptHeader: string
  ): AsyncGenerator<string, void, unknown> {
    const encoder = new EventEncoder({ accept: acceptHeader });

    // 发送开始事件
    const startEvent: EventData = {
      type: EventType.RUN_STARTED,
      threadId: inputData.threadId,
      runId: inputData.runId,
      toolCalls: [],
      messages: [],
      toolCallArgs: "",
      content: "",
    };
    yield encoder.encode(startEvent);

    try {
      // 准备消息和工具
      let messages = inputData.messages
        ? this.convertMessagesToOpenAIFormat(inputData.messages)
        : [];
      if (inputData.context) {
        messages = this.addContextToMessages(messages, inputData.context);
      }
      const tools = inputData.tools
        ? this.convertToolsToOpenAIFormat(inputData.tools)
        : [];

      const relay = getAgentRelayConnection();
      const apiKey = relay?.apiKey ?? this.config.apiKey;
      if (!apiKey) throw new Error("请配置模型 API Key，或在需求评审台启用统一中转站。");
      const request = {
        model: relay?.model ?? this.config.model,
        messages,
        tools: tools.length ? tools : undefined,
      };
      let stream: AsyncIterable<OpenAI.Chat.ChatCompletionChunk>;
      if (relay?.protocol === "responses") {
        const previous = this.responses?.connection;
        if (!this.responses || previous?.apiKey !== apiKey ||
            previous.baseUrl !== relay.baseUrl || previous.model !== relay.model) {
          this.responses = {
            connection: relay,
            client: new ResponsesModelClient(apiKey, relay.baseUrl),
          };
        }
        // The AG-UI handler completes one tool call per run.
        stream = this.responses.client.stream({ ...request, parallelToolCalls: false });
      } else {
        this.responses = undefined;
        const client = new OpenAI({
          apiKey,
          baseURL: relay?.baseUrl ?? this.config.baseURL,
          dangerouslyAllowBrowser: true,
        });
        stream = await client.chat.completions.create({ ...request, stream: true });
      }

      // 处理流
      const processor = new StreamProcessor(encoder);
      processor.addHandler("text", new TextMessageHandler(encoder));
      processor.addHandler("tool", new ToolCallHandler(encoder));
      yield* processor.process(stream);
    } catch (error) {
      yield* this.handleError(error as Error, encoder);
    }

    // 发送结束事件
    const endEvent: EventData = {
      type: EventType.RUN_FINISHED,
      threadId: inputData.threadId,
      runId: inputData.runId,
      toolCalls: [],
      messages: [],
      toolCallArgs: "",
      content: "",
    };
    yield encoder.encode(endEvent);
  }

  private async *handleError(
    error: Error,
    encoder: EventEncoder
  ): AsyncGenerator<string, void, unknown> {
    const event: EventData = {
      type: EventType.RUN_ERROR,
      error: {
        message: error.message,
      },
    };
    console.error("[OpenAIAgent][handleError]:", error);
    yield encoder.encode(event);
  }
}
