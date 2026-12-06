# 跨筛选查看本批结果 v0.48.0

刷新同一个标签页后，可以直接在「需求任务」查看已恢复的批次进度和明细。切换标题、验收进度或归档筛选时，明细、整批下载和有效简报仍可访问，明细里的状态筛选也会保留。

如果当前在其他任务范围，展开有待处理项的批次，点击「前往待生成摘要」。这会切换到未归档任务的待生成摘要范围，并保留标题搜索。进入后可手动重试或续跑符合当前筛选条件的任务。

## 阅读代码

1. 看页面如何分别传递任务勾选和批次结果，以及如何切换到待生成范围。[评审台页面](../../../src/common/features/requirement-review/components/requirement-review-page.tsx)
2. 查看任务列表与独立批次面板之间怎样传递明细、进度和下载操作。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx) · [批次面板](../../../src/common/features/requirement-review/components/review-acceptance-summary-batch-results.tsx)
3. 对照页面测试，检查恢复、查看、下载和前往待生成范围的链路。[页面测试](../../../src/common/features/requirement-review/components/__tests__/requirement-review-page.test.tsx)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。18 个测试套件、281 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32030 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中用模拟 Responses 验证停止后刷新。默认筛选、归档和待确认验收范围均可查看本批，整批明细下载与预期逐字节一致。前往待生成摘要后，标题与明细状态筛选均保留，手动续跑只请求符合条件的未开始项。续跑前后的简报和原验收证据均核对通过。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求任务中查看最近一批的结果。[需求评审台](http://127.0.0.1:3000/#/review)
