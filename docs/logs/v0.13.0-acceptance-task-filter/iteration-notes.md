# 验收任务筛选 v0.13.0

左侧「需求任务」新增「验收进度」。选择一个进度后，可以继续叠加标题搜索和归档筛选。选择「全部状态」可查看当前归档范围内的评审与验收任务。

| 任务状态 | 判定依据 |
|---|---|
| 待验收 | 需求已确认，仍有条目待验收 |
| 待复测 | 至少一项最新保存的结果为未通过 |
| 待确认验收 | 所有条目均已保存为通过，等待人工确认 |
| 验收完成 | 所有条目通过并已确认验收完成 |

未通过项优先归入「待复测」。保存结果后，列表会重新判断任务进度。例如在「待复测」中处理完最后一个未通过项，任务会移至对应的新状态，详情页可继续操作。

## 阅读代码

- [任务摘要](../../../src/common/features/requirement-review/services/review-workspace.ts) 根据最新确认稿和已保存结果推导任务状态。
- [评审状态](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts) 组合归档、标题和验收进度三个条件。
- [任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx) 展示状态、筛选控件和匹配结果。

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

构建和 TypeScript 检查通过。11 个 Jest 测试套件共 140 项通过。Lint 为 0 个错误、70 条既有警告。

隔离 Chrome 导入七个演练任务，检查全部状态及四种验收进度选项。组合「待复测」、大小写混合的标题关键词与归档筛选，匹配的任务随范围更新。保存复测通过后，任务转为待确认验收，打开的详情可继续确认。随后验证验收完成筛选可找到该任务，刷新会恢复任务并选中「全部状态」。

## 本地运行

运行 `.\start-review.cmd`，在评审台左侧「需求任务」选择验收进度。打开匹配的任务可继续记录验收或复测结果。[需求评审台](http://127.0.0.1:3000/#/review)
