# 批量摘要任务明细 v0.41.0

批量生成验收交付摘要后，在进度区展开「查看本批任务结果」。每项任务按提交顺序显示「未开始」「正在生成」「已保存」「已跳过」或「生成失败」。同名任务会显示任务编号，成功项从待生成列表移出后仍可在本批明细里查看。

停止后，排队的任务在明细中显示为「未开始」。失败和未开始的可见任务仍可重新提交。再次提交会更新本批明细，历史摘要随任务保存。

## 阅读代码

1. 查看 Hook 如何从提交时的任务建立明细，再在每项请求开始和结束时更新结果。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
2. 查看任务列表怎样展示明细和状态，并区分同名任务。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx)
3. 对照页面回归测试中的部分失败、等待停止和重新提交场景。[页面测试](../../../src/common/features/requirement-review/components/__tests__/requirement-review-page.test.tsx)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。17 个测试套件、270 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32016 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中导入虚构任务。模拟 Responses 验证了提交顺序、生成中的状态、成功项移出待生成列表后仍显示已保存、失败项状态以及停止后的未开始项。重试期间改变尚未请求的任务标题，明细显示已跳过，实际请求未发给该项。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求任务中启动批量摘要生成，再展开本批任务结果。[需求评审台](http://127.0.0.1:3000/#/review)
