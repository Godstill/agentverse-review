# 批量摘要可停止 v0.40.0

在「需求任务」中批量生成验收交付摘要。如果还有排队的任务，可以点击「完成当前项后停止」。当前请求结束后，页面会显示已处理和未开始的数量。已生成的摘要照常保存，可打开本批简报核对或下载。

可见的未开始任务和失败任务会保留勾选。再次点击「批量生成验收交付摘要」即可提交仍选中的任务，并开始新一批。单项生成和批量的最后一项按当前请求完成。

## 阅读代码

1. 查看任务列表怎样展示停止请求、等待状态和未开始数量。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx)
2. 查看 Hook 如何在两次模型请求之间检查停止信号，并通过原有选择和保存逻辑处理结果。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
3. 看页面测试如何挂起首个响应，发出停止指令，再验证后续请求边界。[页面回归测试](../../../src/common/features/requirement-review/components/__tests__/requirement-review-page.test.tsx)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。17 个测试套件、270 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32014 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中载入三条虚构任务。延迟首条模拟 Responses 请求并点击停止，放行后只保存首项，进度显示未开始 2 项。两项保留勾选，重新提交后各请求一次。首批简报只含已完成项，下载与预览逐字节一致，刷新后所有已生成摘要及验收记录仍在。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求任务列表勾选多项并启动批量生成摘要。[需求评审台](http://127.0.0.1:3000/#/review)
