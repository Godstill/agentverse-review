# 需求评审台 v0.2.0

上游基线为 Peiiii/AgentVerse `3c17c54`。首页现在打开需求评审工作台。分析和评审角色各用可选模型，草稿、关联意见与返修版本保存在浏览器。用户确认最新无阻塞版本后可导出 Markdown，原专家讨论入口仍可打开。

- 核心模块在 `src/common/features/requirement-review/`。
- 模型调用复用 `src/core/repositories/ai.client.ts` 和原有直连适配器。
- 新工作台启动时可以现场输入 API Key，凭证保存在页面内存中。
- 应用使用自己的本地名称与构建配置，保留上游 MIT 许可证。

## 验证

```powershell
pnpm run build
pnpm run lint
pnpm test --runInBand
```

构建和类型检查通过。Lint 为 0 错误，70 条警告与上游基线相同。Jest 27 条原有测试通过。

在仓库外使用 Chrome 加载生产构建，对 DeepSeek 与 OpenAI 的 6 次请求模拟响应。通过的验收点包括两个角色的模型参数、无效评审重试、返修范围校验、草稿版本持久化、审核确认和 Markdown 下载、专家讨论往返、重置确认与窄屏无横向溢出。

## 本地运行和构建

在 Windows 从项目根目录运行 `.\start-review.cmd`，打开 [需求评审台](http://127.0.0.1:3000/#/review)。`npm.cmd run build` 生成 `dist/`。启动脚本经过复用运行实例和端口冲突测试。3000 已有评审台时显示现有地址。遇到其他服务占用请求端口时，Vite 使用下一个可用端口。当前变更作为本地副本交付。
