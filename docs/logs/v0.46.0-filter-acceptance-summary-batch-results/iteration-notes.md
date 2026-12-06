# 按状态筛选本批任务 v0.46.0

展开「查看本批任务结果」，用「本批任务状态」选取「未开始」「正在生成」「已保存」「已跳过」或「生成失败」。列表保留提交顺序，并显示匹配项数与总数。原批次重试或续跑时，当前筛选会跟随状态更新。另起一批时，默认显示全部状态。

这个状态菜单用于查看明细。下载仍覆盖整批。继续和重试按钮的范围由原批次状态及上方任务筛选共同决定。

## 阅读代码

1. 看任务列表如何管理查看状态，在原批次状态变化时保留选择，并显示匹配数量。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx)
2. 看 Hook 怎样区分新批次与原批次重试或续跑。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
3. 对照页面测试中的状态更新、整批导出和新批次恢复全部状态。[页面测试](../../../src/common/features/requirement-review/components/__tests__/requirement-review-page.test.tsx)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。17 个测试套件、275 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32026 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中用模拟 Responses 验证状态筛选、匹配数量和空结果。只显示失败项时，实际下载仍包含原顺序的整批明细。原批重试和续跑保留查看状态，手动提交新批后恢复全部状态。模型请求只覆盖预期任务，原验收记录保持原样。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在批量摘要明细中切换「本批任务状态」。[需求评审台](http://127.0.0.1:3000/#/review)
