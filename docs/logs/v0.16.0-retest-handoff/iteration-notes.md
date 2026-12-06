# 待复测交接 v0.16.0

未通过的验收条目默认待修复。修复后可点击「标记待复测」，记录当次交接时间。需要继续修复时点击「撤回复测交接」。修复说明可一并填写。

只要有一项当前失败尚未交接，任务就列为待修复。当前失败全部交接后，任务进入待复测。两种进度都可在任务列表筛选及导出当前问题。

待复测条目可保存实际复测结果，包括与上次结果和备注相同的失败。保存时原结果、修复说明及交接时间进入「复测记录」，新的失败回到待修复。当前问题清单可查看交接时间，确认版本的 Markdown 和 JSON 备份包括历史交接。归档任务可查看这些记录。

## 阅读代码

- [验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts) 保存或撤回当前失败的交接时间，并在复测时写入历史。
- [任务摘要](../../../src/common/features/requirement-review/services/review-workspace.ts) 依据当前失败项推导待修复与待复测。
- [JSON 备份](../../../src/common/features/requirement-review/services/review-backup.ts) 和 [Markdown 导出](../../../src/common/features/requirement-review/services/review-document.ts) 负责校验、恢复与交接时间展示。

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

构建和 TypeScript 检查通过。11 个 Jest 测试套件共 154 项通过。Lint 为 0 个错误、70 条既有警告。

隔离 Chrome 导入包含两个失败项的任务。验证部分交接时仍可按待修复筛选，两项都交接后转为待复测，撤回后回到待修复。刷新、归档和问题清单导出可查看已保存的交接时间。复测通过后，交接时间随原失败进入历史。已核对确认版本的 Markdown 和 JSON，并在空白浏览器恢复当前和历史交接，验证相同的复测失败也可形成新记录。

## 本地运行

运行 `.\start-review.cmd`，在已确认任务的「验收清单」将失败项标记待复测，再按实际情况保存复测结果。[需求评审台](http://127.0.0.1:3000/#/review)
