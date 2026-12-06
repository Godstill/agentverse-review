# 批量任务全选与清空 v0.38.0

在「需求任务」选择「待确认验收」或「验收完成 · 待生成摘要」，可以点击「全选当前筛选」，一次勾选当前范围内所有可进行相应操作的未归档任务。滚动列表中尚未看到的匹配任务也会选中。可以逐项取消勾选，或点击「清空选择」。

选完后点击对应的批量按钮提交。若调整标题或验收进度筛选，已隐藏的任务会从选择中移除。摘要生成模式也可以从「验收完成」进入，全选时自动略过已经有摘要的任务。

## 阅读代码

1. 查看任务列表的全选、清空和单项勾选怎样反映同一个选择状态。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx)
2. 查看 Hook 如何使用当前可见任务范围构建目标快照，并在筛选变动后移除隐藏目标。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
3. 对照批量确认和摘要生成的目标校验，理解提交时怎样核对选中任务的记录。[工作区服务](../../../src/common/features/requirement-review/services/review-workspace.ts) · [摘要服务](../../../src/common/features/requirement-review/services/review-acceptance-summary.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。17 个测试套件、268 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32010 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中导入虚构任务。全选覆盖当前范围内 9 项，包括滚动区域外的条目。核对了标题筛选、清空、单项取消、空列表禁用，以及批量确认只更新选中的任务。摘要模式中核对了已有摘要会被略过，勾选和清空没有发出模型请求，提交后只为剩余选中项发出一条模拟 Responses 请求。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求任务中打开待确认或待生成摘要筛选。[需求评审台](http://127.0.0.1:3000/#/review)
