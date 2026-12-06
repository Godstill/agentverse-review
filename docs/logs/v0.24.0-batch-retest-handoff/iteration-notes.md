# 批量交接复测 v0.24.0

展开「待修复队列」，勾选准备交接的验收项，点击「批量交接复测」。可以跨任务选择，同一个需求编号按所属任务分别勾选。成功后，这些条目进入待复测队列，可从任意条目继续复测。原有修复说明、失败备注、证据和历史会随条目保留。

标签页同步后，已失效的勾选会取消。提交时会再次从浏览器读取最新记录。如果本次提交的任一条目已经修改、归档或交接，整批保留原状，并提示重新勾选。存储写入失败时保留当前选择，以便重试。

## 阅读代码

1. 看待修复队列怎样分开处理打开任务、勾选条目和交接。[验收队列组件](../../../src/common/features/requirement-review/components/review-acceptance-queue.tsx)
2. 看工作台怎样暂存勾选时的记录、剔除已失效的选择，并一次保存整个工作区。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
3. 看交接怎样复用单条验收状态更新，并在任一所选记录失效时放弃整批更新。[工作区服务](../../../src/common/features/requirement-review/services/review-workspace.ts) · [验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过，13 个测试套件的 214 项测试通过。Lint 无错误，保留 70 条已有警告。构建仍会提示 CSS 压缩和产物体积警告。

用 `node.exe node_modules/vite/bin/vite.js preview --port 31989 --host 127.0.0.1 --strictPort` 预览生产构建。在临时目录用 Chrome 导入演练任务，验证了跨任务区分同编号条目、提交前记录变更时整批零写入、成功批次只写一次工作区，以及未选条目保留和刷新后队列恢复。临时文件已清理，预览服务已停止。

## 本地运行

运行 `.\start-review.cmd`，打开需求评审台，在「待修复队列」选择准备交接的条目。[需求评审台](http://127.0.0.1:3000/#/review)
