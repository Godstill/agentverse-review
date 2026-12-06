# 最终验收确认 v0.11.0

需求确认后，在「验收清单」逐条保存实际结果。所有条目的最新结果均为「通过」时，可点击「确认验收完成」。工作台记录完成时间，任务列表显示「验收完成」。

验收完成后可查看用例、备注和复测记录。需要修改或继续复测时，点击「撤回验收确认」恢复编辑。归档任务可查看完成时间，恢复任务后可撤回。

已完成任务导出的 Markdown 包含验收结论，JSON 备份可恢复完成时间。导入时校验确认稿和对应的验收结果。旧版备份可继续导入。

## 阅读代码

- [验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts) 依据已保存的结果判断确认条件，并处理确认或撤回。
- [评审状态](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts) 在写入前重新读取任务，按当前已保存的结果执行变更。
- [验收清单](../../../src/common/features/requirement-review/components/review-acceptance-checklist.tsx) 呈现验收动作、完成时间和历史记录。

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

构建和 TypeScript 检查通过。Lint 为 0 个错误、70 条既有警告。11 个 Jest 测试套件共 131 项通过。

隔离 Chrome 导入已确认的两条需求，验证待验收或未通过时无法确认，两条都保存为通过后可确认。刷新后仍可查看完成时间、用例和复测记录。检查 Markdown 的验收结论，并在空白浏览器环境从 JSON 恢复。已验证归档后可查看，恢复并撤回后可保存未通过结果。

## 本地运行

运行 `.\start-review.cmd`，打开已确认需求的最新版本，在「验收清单」保存实际结果。全部通过后点击「确认验收完成」。[需求评审台](http://127.0.0.1:3000/#/review)
