# 批量确认验收完成 v0.31.0

在「需求任务」选择「未归档」，再把「验收进度」切换到「待确认验收」。勾选已核对的任务并点击「批量确认验收完成」。批量操作只处理当前列表里已选且全部验收项通过的任务。改变标题筛选时，离开当前范围的任务会取消勾选。

保存前会重新核对每项任务的确认版本和验收结果。任一所选任务已变更时，整批保留原状。遇到存储写入问题时，可用当前选择再次提交。

完成时间与各项结果可从「验收完成」筛选查看，或导出筛选交付简报。需要继续复测时，打开对应任务即可撤回验收确认。

## 阅读代码

1. 看未归档任务的待确认筛选怎样显示勾选和提交按钮。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx)
2. 看工作台如何保持可见选择，并一次保存整个工作区。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
3. 看批量确认怎样核对已通过结果并复用单项验收完成规则。[工作区服务](../../../src/common/features/requirement-review/services/review-workspace.ts) · [验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过，16 个测试套件的 256 项测试通过。全量 ESLint 无错误，Hook 依赖警告为 0，其余警告 58 条。构建仍会提示 CSS 压缩和产物体积警告。

用 `node.exe node_modules/vite/bin/vite.js preview --port 31998 --host 127.0.0.1 --strictPort` 预览生产构建，在临时 Chrome 配置中导入演练任务。验证了待确认与归档筛选、标题筛选清理隐藏选择、冲突时整批零写入、成功时一次保存、原结果和证据历史、未选和当前任务、交付简报导出及刷新恢复。预览和临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求评审台按「待确认验收」筛选任务。[需求评审台](http://127.0.0.1:3000/#/review)
