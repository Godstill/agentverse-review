# 刷新后恢复本批任务 v0.47.0

批量生成停止或完成后，浏览器会为当前标签页保存一份记录。刷新后，在「需求任务」选择「验收完成 · 待生成摘要」或「验收完成」，即可再次查看本批明细、下载和预览。需要继续时，点击明细中的续跑或重试按钮。系统按当前验收记录和筛选范围重新确定可处理任务。

恢复以最近一次停止或完成后的记录为准。刷新只恢复界面状态，模型请求由手动提交触发。简报会校验当前任务和摘要是否仍与本批保存结果一致。记录保留在当前标签页会话中，已生成摘要随任务保存。

## 阅读代码

1. 看工作台如何在批次结束时保存记录，并在页面初次加载时恢复。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
2. 看存储服务怎样校验批次明细和摘要对应的任务状态。[批次存储服务](../../../src/common/features/requirement-review/services/review-acceptance-summary-batch-checkpoint.ts)
3. 对照 Hook 测试，确认恢复后只由用户操作触发续跑。[Hook 测试](../../../src/common/features/requirement-review/hooks/__tests__/use-requirement-review.test.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。18 个测试套件、280 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32028 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中用模拟 Responses 验证停止和完成后的同标签页恢复。刷新未触发请求，手动续跑只请求未开始项。恢复后的明细、简报下载均逐字节核对，撤回验收后对应摘要从简报移除。独立打开的空白标签页从空批次开始。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，停止一次批量摘要生成后刷新同一个标签页，再打开摘要筛选。[需求评审台](http://127.0.0.1:3000/#/review)
