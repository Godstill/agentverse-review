# 从批次明细打开任务 v0.49.0

展开「查看本批任务结果」，点击任务标题，即可打开对应需求详情。页面会将焦点移到任务标题，便于继续核对验收记录。当前的标题、归档、验收进度及明细状态筛选会保留。

已归档的任务可以查看详情。工作区中已移除的任务以历史记录显示在明细里，整批下载仍保留这些行。

## 阅读代码

1. 查看批次面板如何根据工作区内仍存在的任务显示打开入口。[批次面板](../../../src/common/features/requirement-review/components/review-acceptance-summary-batch-results.tsx)
2. 看页面如何复用任务切换、重置详情视图并把焦点移到对应标题。[评审台页面](../../../src/common/features/requirement-review/components/requirement-review-page.tsx)
3. 看 Hook 如何在打开任务时保留已有筛选，并用任务编号核对可打开范围。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。18 个测试套件、282 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32032 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中载入虚构任务及批次。验证了两个归档方向的任务打开、标题焦点、滚动位置、四类筛选保留和已移除历史行。打开前后明细下载逐字节一致，工作区记录只更新当前任务，测试没有发出模型请求。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，打开任务批次明细并点击任一可打开的任务标题。[需求评审台](http://127.0.0.1:3000/#/review)
