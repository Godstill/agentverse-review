# 跨任务待复测队列 v0.17.0

左侧「待复测队列」按交接时间从早到晚列出未归档任务中已交接的当前失败项。即使同一任务还有待修复项，也可以从队列找到已交接的条目。标题搜索、归档和进度筛选仍用于左侧的任务列表，队列覆盖所有未归档任务。

点击队列条目会打开该任务的最新确认稿，并将焦点移到对应的验收条目。同编号的需求按各自所属任务定位。保存复测结果、撤回交接或归档任务后，队列即时更新。

## 阅读代码

- [工作区服务](../../../src/common/features/requirement-review/services/review-workspace.ts) 从当前已保存验收结果推导队列。
- 队列显示任务标题、需求及交接时间。[验收队列组件](../../../src/common/features/requirement-review/components/review-acceptance-queue.tsx)
- [需求评审页](../../../src/common/features/requirement-review/components/requirement-review-page.tsx) 与 [验收清单](../../../src/common/features/requirement-review/components/review-acceptance-checklist.tsx) 共同切换任务并定位条目。

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

构建和 TypeScript 检查通过。11 个 Jest 测试套件共 157 项通过。Lint 为 0 个错误、70 条既有警告。

隔离 Chrome 验证了混合任务中的待复测项、交接时间排序，以及使用任务筛选时的队列范围。点击两个任务中同为 R1 的条目，均打开各自最新确认稿并聚焦正确的验收项。保存复测结果和归档后，对应队列条目随即移除，刷新后结果可恢复。

## 本地运行

运行 `.\start-review.cmd`。有未归档待复测条目时，展开左侧「待复测队列」，点选条目并保存实际复测结果。[需求评审台](http://127.0.0.1:3000/#/review)
