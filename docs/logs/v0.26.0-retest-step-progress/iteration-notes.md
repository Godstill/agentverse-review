# 复测步骤进度 v0.26.0

在待复测条目的「复测建议」中勾选已经执行的步骤。进度会立即保存，刷新后可接着勾选。核对预期结果后，仍可通过原有「保存复测结果」记录实际通过或未通过。保存结果时，本轮进度会随建议进入复测历史，归档后可查看。

建议重新生成、修复说明变更或交接撤回时，从头记录步骤。工作区保存会核对当前建议，并合并仍属于同一份建议的步骤更新。跨标签页已更换建议时，可根据提示核对当前步骤。

完整 Markdown 与验收问题清单会用任务列表语法显示已记录的勾选进度。JSON 备份保留当前和历史进度，兼容没有进度字段的 v1 备份。

## 阅读代码

1. 看当前建议和历史建议如何共用步骤和进度显示。[验收清单](../../../src/common/features/requirement-review/components/review-acceptance-checklist.tsx)
2. 看单步勾选如何确认当前建议，及复测结果保存时怎样保留原进度。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts) · [验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts)
3. 看实际步骤索引如何校验、导出和恢复。[复测建议校验](../../../src/common/features/requirement-review/services/review-retest-advice.ts) · [Markdown 导出](../../../src/common/features/requirement-review/services/review-document.ts) · [JSON 备份](../../../src/common/features/requirement-review/services/review-backup.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过，16 个测试套件的 230 项测试通过。全量 ESLint 无错误，Hook 依赖警告保持为 0，其余警告共 58 条。构建仍会提示 CSS 压缩和产物体积警告。

用 `node.exe node_modules/vite/bin/vite.js preview --port 31993 --host 127.0.0.1 --strictPort` 预览生产构建。在临时 Chrome 配置中导入一份 v1 演练备份，验证了勾选与取消、刷新、归档只读、手工保存验收结果、历史进度、问题清单与完整 Markdown 导出，以及在新浏览器配置里恢复 JSON 备份。

## 本地运行

运行 `.\start-review.cmd`，在「待复测队列」打开已有建议的条目。[需求评审台](http://127.0.0.1:3000/#/review)
