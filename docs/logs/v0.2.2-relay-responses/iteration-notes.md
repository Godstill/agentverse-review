# Responses 中转站接入

## 改动

- 「统一中转站」新增接口选择，新配置默认选 Responses，模型 ID 预填 `gpt-6.1-sol`。已有 Chat Completions 配置沿用原接口。
- Responses 适配器将请求发送到中转站的 `/responses`，把 SSE 文本事件和函数调用转换成项目现有的流式消息。需求评审汇总文本后继续使用原有 JSON 校验。
- 评审和专家讨论通过模型服务调用适配器，单聊和角色配置助手通过浏览器 Agent 调用同一个适配器。工具输出使用 Responses 的 `call_id` 配对，后续请求可携带中转站返回的加密推理项。 [Responses API 迁移指南](https://developers.openai.com/api/docs/guides/migrate-to-responses)

## 验证

- `npm.cmd run build` 通过，包含 TypeScript 检查。
- `npm.cmd run lint` 无错误，有 70 条既有警告。`npm.cmd test -- --runInBand` 通过 27 项测试。
- Chrome 冒烟测试使用隔离浏览器和模拟中转站。通过页面完成初稿、评审、返修、复评及确认。专家讨论完成两个工具调用并回传结果，单聊完成一轮工具调用和后续流式回复。
- 验证了请求中的模型和 Bearer Key、刷新后重新输入 Key、HTTP 错误、流提前结束，以及切换到 Chat Completions 后的调用。真实中转站需用该站提供的地址、模型 ID 和凭证联调。

后续已用 `gpt-6.1-sol` 完成真实联调、工具结果回传、两轮返修和确认导出；跨域问题通过本机转发解决，详见 [v0.2.3](../v0.2.3-local-relay/iteration-notes.md)。

## 本地使用

在项目根目录运行 `./start-review.cmd`，打开评审台。在「统一中转站」选择 Responses，填写地址与 API Key，核对模型 ID 后启用。 [需求评审台](http://127.0.0.1:3000/#/review)
