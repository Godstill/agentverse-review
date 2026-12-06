# 修复说明与复测交接 v0.15.0

在验收清单中，将条目的结果保存为「未通过」，即可填写和保存这次失败对应的修复说明。验收结果由用户根据实际复测另行保存。

单任务和跨任务问题清单均会带上当前未通过项的修复说明。保存新的验收结果后，原说明与旧结果、备注一并进入「复测记录」。确认版本的 Markdown 和 JSON 备份会保存修复记录，归档任务也可查阅。

## 阅读代码

- [验收记录服务](../../../src/common/features/requirement-review/services/review-acceptance.ts) 将修复说明关联到最新失败，写入时校验该次失败，复测时转入历史。
- [验收清单](../../../src/common/features/requirement-review/components/review-acceptance-checklist.tsx) 提供修复说明输入和历史查看。
- [Markdown 导出](../../../src/common/features/requirement-review/services/review-document.ts) 和 [JSON 备份](../../../src/common/features/requirement-review/services/review-backup.ts) 负责交接与恢复。

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

构建和 TypeScript 检查通过。11 个 Jest 测试套件共 149 项通过。Lint 为 0 个错误、70 条既有警告。

隔离 Chrome 在失败条目下保存多行修复说明，刷新后核对验收结果、备注和修复说明。检查单任务和跨任务 Markdown，确认归档仍可查看。恢复任务并保存复测通过后，修复说明与旧失败一并进入历史。已核对确认版本的 Markdown 及 JSON，并在空白浏览器环境导入 JSON 恢复历史。

## 本地运行

运行 `.\start-review.cmd`，在「验收清单」填写未通过项的「修复说明」。保存复测结果后，展开「复测记录」查看对应的失败和修复说明。[需求评审台](http://127.0.0.1:3000/#/review)
