# 复测结果草稿 v0.29.0

打开待复测条目，填写验收结果、备注和证据链接，再点「保存复测草稿」。切换任务或刷新后，重新打开条目即可继续填写。保存草稿时，当前验收状态、失败证据和步骤进度照常显示。

点「保存复测结果」正式记录本轮结果，原失败及建议进度进入复测历史，草稿随之清除。撤回复测交接也会清除本轮草稿。提交前会核对最新记录和草稿，避免旧标签页覆盖较新的内容。

工作区 JSON 备份可以导入已保存的草稿。Markdown 报告以正式验收记录为准。

## 阅读代码

1. 看复测表单如何恢复已保存内容，并区分保存草稿和保存结果。[验收清单](../../../src/common/features/requirement-review/components/review-acceptance-checklist.tsx)
2. 看写入前怎样核对交接记录和草稿，以及提交正式结果时怎样写入历史。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts) · [验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts)
3. 看 v1 备份怎样校验并恢复当前草稿。[JSON 备份](../../../src/common/features/requirement-review/services/review-backup.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过，16 个测试套件的 244 项测试通过。全量 ESLint 无错误，Hook 依赖警告为 0，其余警告 58 条。构建仍会提示 CSS 压缩和产物体积警告。

用 `node.exe node_modules/vite/bin/vite.js preview --port 31996 --host 127.0.0.1 --strictPort` 预览生产构建，在临时 Chrome 配置中导入演练数据。验证了草稿保存、切换任务、刷新、归档只读、Markdown 导出正式记录、JSON 草稿恢复以及正式保存后历史保留。预览和临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，打开需求评审台的待复测条目。[需求评审台](http://127.0.0.1:3000/#/review)
