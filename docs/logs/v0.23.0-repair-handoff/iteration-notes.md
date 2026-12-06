# 保存修复说明并交接复测 v0.23.0

从「待修复队列」打开失败条目，编辑修复说明，然后点击「保存说明并交接复测」。新版说明和交接时间会一起保存，条目随即进入待复测队列。继续使用「保存修复说明」可以先记录修复情况，稍后再点「标记待复测」。

保存动作会再次核对浏览器中最新的失败记录。其他标签页已经改过该记录时，可按提示核对并重新交接。写入失败时，页面和浏览器仍保留上一次已保存的说明与交接状态。撤回复测交接时保留已保存的修复说明。

## 阅读代码

1. 从修复说明表单看单独保存和一键交接的输入条件，以及两个按钮如何取得当前说明。[验收清单](../../../src/common/features/requirement-review/components/review-acceptance-checklist.tsx)
2. 跟到工作台保存入口，看如何用当前失败记录核对最新工作区，并在写入成功后更新队列。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
3. 看修复说明和交接时间如何共用一次验收记录更新，以及工作区服务如何决定条目会显示在哪条队列。[验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts) · [工作区服务](../../../src/common/features/requirement-review/services/review-workspace.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过，13 个测试套件的 207 项测试通过。Lint 无错误，保留 70 条已有警告。构建仍会提示 CSS 压缩和产物体积警告。

用 `node.exe node_modules/vite/bin/vite.js preview --port 31988 --host 127.0.0.1 --strictPort` 预览生产构建，在临时目录用 Chrome 导入演练任务。一键交接只写入一次工作区记录，同次写入包含修复说明和交接时间，并保留原失败结果、证据和历史。演练还验证了空白说明和处理中状态、队列切换、刷新、撤回、归档和单独保存流程。临时文件已清理，预览服务已停止。

## 本地运行

运行 `.\start-review.cmd`，在需求评审台打开待修复条目。[需求评审台](http://127.0.0.1:3000/#/review)
