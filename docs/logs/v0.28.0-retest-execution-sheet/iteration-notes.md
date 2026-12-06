# 复测执行单 v0.28.0

展开「待复测队列」，按复测进度筛选后点击「导出筛选复测单」，即可下载 `复测执行单.md`。文件沿用队列顺序，列出各条目的任务编号、交接时间、验收条件、已有的修复说明和建议。已有建议的条目会用 Markdown 勾选框记录导出当时的步骤进度。待生成建议的条目也会提供验收条件。

导出范围来自待复测队列及其进度筛选。没有匹配条目时，导出按钮会禁用。

## 阅读代码

1. 从按钮跟到工作台，查看导出操作如何取得当前队列筛选和工作区数据。[验收队列组件](../../../src/common/features/requirement-review/components/review-acceptance-queue.tsx) · [工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
2. 看队列和导出如何共用同一套可见范围、排序和进度筛选。[工作区服务](../../../src/common/features/requirement-review/services/review-workspace.ts)
3. 看执行单怎样复用已有的复测建议和安全 Markdown 格式。[Markdown 导出](../../../src/common/features/requirement-review/services/review-document.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过，16 个测试套件的 236 项测试通过。全量 ESLint 无错误，Hook 依赖警告为 0，其余警告 58 条。构建仍会提示 CSS 压缩和产物体积警告。

用 `node.exe node_modules/vite/bin/vite.js preview --port 31995 --host 127.0.0.1 --strictPort` 预览生产构建。在临时 Chrome 配置中导入六条演练任务，验证了四种筛选、交接时间顺序、跨任务同编号、下载文件名和内容、步骤进度变更后的重新导出及空结果。预览和临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求评审台展开「待复测队列」。[需求评审台](http://127.0.0.1:3000/#/review)
