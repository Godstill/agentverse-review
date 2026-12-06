# 统一 GPT 中转站

需求评审台新增「统一中转站」，接受 OpenAI 兼容的 Chat Completions Base URL、API Key 和模型 ID。模型字段预填 `gpt-6.1-sol`，可按中转站实际名称修改。

启用后，评审、返修及专家讨论经 `createAIServiceForProvider()` 采用共享连接。单聊、全能助手和角色配置助手经 `OpenAIAgent.run()` 在请求开始时读取同一连接。页面切换保留本标签页以内的 Key，刷新后需要重新填入。浏览器只保存 Base URL 和模型 ID。

## 验证

- `npm.cmd run build` 通过，覆盖 TypeScript 类型检查。
- `npm.cmd run lint` 通过，0 个错误，70 条上游警告。
- `npm.cmd test -- --runInBand` 通过，27 条测试全绿。
- 隔离 Chrome 冒烟拦截了分析、评审、返修、复评、专家流式调用和单聊流式调用。六条请求的目标、Bearer Key 和模型参数一致。刷新后缺少 Key 时停止调用，关闭中转站后可回到各角色的直连模型选择。
- 真实中转站的别名、凭证和接口行为需用该站配置联调。

## 启动

从 Windows 项目目录运行 `.\start-review.cmd`，打开 [需求评审台](http://127.0.0.1:3000/#/review)。填入统一中转站配置并启用，下一次请求开始使用。
