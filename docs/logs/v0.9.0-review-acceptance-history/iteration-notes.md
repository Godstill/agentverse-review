# 验收复测记录 v0.9.0

已确认需求的验收清单支持复测留痕。修改并保存某一条目的结果或备注后，可展开「复测记录」，按从新到旧的顺序查看该条目的历史。清单上方按最新结果统计，归档后仍可查阅。

新记录会保存时间。旧版任务和 JSON 备份可直接使用，旧记录按原有内容展示。Markdown 在各条目下列出复测前的记录，JSON 备份包含当前结果和历史。

## 阅读代码

- [验收记录服务](../../../src/common/features/requirement-review/services/review-acceptance.ts) 在保存时把旧结果加入历史，并保留最新结果供清单统计。
- [验收清单组件](../../../src/common/features/requirement-review/components/review-acceptance-checklist.tsx) 负责编辑和显示最新结果，并提供逐条展开的复测记录。
- [Markdown 导出](../../../src/common/features/requirement-review/services/review-document.ts) 和 [JSON 备份](../../../src/common/features/requirement-review/services/review-backup.ts) 分别负责展示和恢复历史。

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

构建和 TypeScript 检查通过。Lint 为 0 个错误、70 条既有警告。Jest 共 10 个套件、108 项测试通过，覆盖验收结果变更、重复保存、刷新恢复、归档查看、Markdown 导出和 JSON 导入校验。

在独立 Vite 端口和无头 Chrome 中导入一份已确认的演练任务。将 R1 从未通过改为通过，核对清单统计、新旧备注和保存时间。刷新后展开复测记录，下载并检查 Markdown 和 JSON。把 JSON 导入另一套空白浏览器数据，确认历史恢复，并验证归档后仍可查看历史和当前备注。

## 本地运行

运行 `.\start-review.cmd` 并打开评审台。选中已确认任务，在「验收清单」中保存复测结果，再展开该条目的「复测记录」。[需求评审台](http://127.0.0.1:3000/#/review)
