# 批量生成复测建议 v0.25.0

展开「待复测队列」，勾选尚未生成建议的条目，点击「批量生成复测建议」。可以跨任务勾选，Agent 按勾选顺序逐条请求和保存。队列显示已处理、已生成、已跳过和失败的数量。保存成功后，条目显示「已有建议」。点开条目即可查看步骤和预期结果，再按实际情况记录复测结果。

每个请求复用「生成复测建议」的模型配置和输入字段。记录在请求发出前或保存前已变更时，该项会跳过。个别请求或写入失败时，其他条目继续生成。仍可处理的失败项保持勾选，方便直接重试。已有建议的条目可打开后单独重新生成。

## 阅读代码

1. 看两个队列怎样共用勾选、进度和任务定位。[验收队列组件](../../../src/common/features/requirement-review/components/review-acceptance-queue.tsx)
2. 跟到串行生成流程，看如何逐条核对最新数据、保存结果并更新进度。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts) · [工作区服务](../../../src/common/features/requirement-review/services/review-workspace.ts)
3. 对照单条和批量共用的模型调用、输入字段及返回格式校验。[模型管理器](../../../src/common/features/requirement-review/managers/review-model.manager.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过，13 个测试套件的 219 项测试通过。Lint 无错误，保留 70 条已有警告。构建仍会提示 CSS 压缩和产物体积警告。

使用 `scripts/start-review.ps1 --port 31991 --strictPort` 在临时浏览器中演练。首条虚构记录通过已配置的 Responses 中转站调用 `gpt-6.1-sol`，返回 HTTP 200。核对了单条请求字段、串行保存、失败项保留选择、只重试剩余项及刷新后的状态。格式错误和重试的响应通过浏览器拦截模拟。

用 `node.exe node_modules/vite/bin/vite.js preview --port 31990 --host 127.0.0.1 --strictPort` 对生产构建重复演练。使用模拟响应核对已有建议、未选择条目与归档任务的请求范围。两个测试实例均已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求评审台打开「待复测队列」。[需求评审台](http://127.0.0.1:3000/#/review)
