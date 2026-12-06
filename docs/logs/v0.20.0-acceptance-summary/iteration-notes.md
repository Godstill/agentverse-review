# 验收交付摘要 Agent v0.20.0

在验收清单保存各项通过结果，点击「确认验收完成」，再点击「生成验收交付摘要」。页面显示一段交付说明和生成模型。摘要使用任务标题、各项验收条件、通过备注及历史失败和修复说明。证据链接保存在验收记录中。

Agent 复用现有的统一中转站配置。角色直连时使用评审模型配置。重新生成失败时，之前保存的摘要可以继续查看。撤回验收确认会清除摘要，下一次确认完成后可根据新记录重新生成。

归档任务可查看已保存的摘要。已确认版本的 Markdown 和工作区 JSON 备份均包含摘要。v1 备份会保留已完成任务中格式有效的摘要，旧备份可照常导入。

## 阅读代码

1. 从「生成验收交付摘要」按钮跟到生成和保存过程。保存前会再次核对任务的完成状态及发送给模型的资料。[验收清单](../../../src/common/features/requirement-review/components/review-acceptance-checklist.tsx) · [工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
2. 对照请求选取的验收字段、中文提示词与模型返回的纯文本格式。[摘要输入与校验](../../../src/common/features/requirement-review/services/review-acceptance-summary.ts) · [模型管理器](../../../src/common/features/requirement-review/managers/review-model.manager.ts)
3. 看工作区怎样在撤回验收时清除摘要，以及两类导出怎样保留摘要和模型。[验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts) · [Markdown 导出](../../../src/common/features/requirement-review/services/review-document.ts) · [JSON 备份](../../../src/common/features/requirement-review/services/review-backup.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

构建和 TypeScript 检查通过，12 个测试套件的 194 项测试通过。Lint 无错误，保留 70 条已有警告。构建仍会提示 CSS 压缩和产物体积警告。

用 `scripts/start-review.ps1 --port 31985 --strictPort` 启动本地测试实例，在临时目录用 Chrome 演练。已配置的中转站通过 Responses 调用 `gpt-6.1-sol` 返回 HTTP 200。浏览器检查了请求字段、模型标识、重新生成失败后的保留行为、归档和恢复、Markdown 与 JSON 备份，以及撤回验收后摘要清除。重新生成失败使用浏览器拦截模拟。

## 本地运行

运行 `.\start-review.cmd`，打开已完成验收的任务。[需求评审台](http://127.0.0.1:3000/#/review)
