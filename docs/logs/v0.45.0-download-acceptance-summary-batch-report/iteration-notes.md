# 下载本批任务明细 v0.45.0

批量生成结束或停止后，展开「查看本批任务结果」，点击「下载本批任务明细」。文件包含状态统计、任务标题、任务编号和当前状态，按原提交顺序记录整批任务。修改标题筛选后，下载仍覆盖本批完整明细。重试或续跑完成后，可以再次下载更新后的结果。

生成期间下载按钮禁用。成功摘要的正文和可选证据链接可从「预览本批交付简报」查看或下载。

## 阅读代码

1. 看工作台如何用同一套计数逻辑更新屏幕进度和下载内容。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts) · [摘要服务](../../../src/common/features/requirement-review/services/review-acceptance-summary.ts)
2. 看文档服务如何按原顺序组装 Markdown，并处理任务标题与编号里的标点和换行。[文档服务](../../../src/common/features/requirement-review/services/review-document.ts)
3. 对照页面测试中的停止、筛选和重试，检查下载内容如何变化。[页面测试](../../../src/common/features/requirement-review/components/__tests__/requirement-review-page.test.tsx)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。17 个测试套件、275 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32024 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中通过模拟 Responses 生成三项任务的批次。运行中下载禁用。停止后按标题筛到一项，下载仍含原顺序的三行及正确统计。重试失败项后再次下载，状态和计数随之更新，两份文件均逐字节符合预期。下载期间工作区没有写入，验收记录保持原样。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求任务中打开已停止或已结束的批次明细。[需求评审台](http://127.0.0.1:3000/#/review)
