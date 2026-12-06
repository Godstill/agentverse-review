# 按交付摘要状态筛选 v0.37.0

在「需求任务」的「验收进度」菜单选择「验收完成 · 待生成摘要」。未归档任务可以勾选后批量生成。成功的任务保存摘要后会从当前列表移出，失败项保留勾选，可以直接重试。

选择「验收完成 · 已有摘要」可核对现有摘要并打开简报预览。两个筛选都支持叠加任务标题和归档状态。预览和直接导出会使用当前筛选包含的已完成任务。

## 阅读代码

1. 查看验收进度菜单怎样加入两项交付摘要筛选。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx)
2. 查看 Hook 如何根据标题、归档状态和验收阶段确定可见范围，再用这个范围约束批量生成、简报预览和直接导出。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
3. 查看任务摘要怎样从已完成验收的记录中得出「已有交付摘要」状态。[工作区服务](../../../src/common/features/requirement-review/services/review-workspace.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。17 个测试套件、268 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32008 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中导入六条虚构任务。核对了摘要状态与标题、归档的组合筛选。使用模拟 Responses 验证首项成功后移出列表、次项失败后保留勾选并单独重试。已有摘要范围内的预览下载和直接导出逐字节一致，刷新后已生成摘要和验收记录均保留。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求任务的「验收进度」中切换交付摘要筛选。[需求评审台](http://127.0.0.1:3000/#/review)
