# 待复测队列进度筛选 v0.27.0

展开「待复测队列」，每条已有建议的需求会显示已完成步数和总步数。在「复测进度筛选」中可查看全部、待生成建议、步骤待完成或步骤已完成的条目。步骤待完成包含已生成建议且尚未执行任何步骤的条目。

筛选范围覆盖所有未归档任务。切换筛选会清空待复测队列的勾选，可在新范围重新选择要批量生成建议的条目。点击任一条目可定位到验收记录。完成最后一步后，该条目会进入「步骤已完成」视图，执行人可在验收清单中保存实际复测结果。

## 阅读代码

1. 看队列如何从已保存建议和有效步骤索引得到进度，再筛选对应条目。[工作区服务](../../../src/common/features/requirement-review/services/review-workspace.ts)
2. 看工作台怎样控制筛选和批量选择的作用范围。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
3. 看队列怎样呈现步骤进度、筛选项和空结果。[验收队列组件](../../../src/common/features/requirement-review/components/review-acceptance-queue.tsx)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过，16 个测试套件的 233 项测试通过。全量 ESLint 无错误，Hook 依赖警告为 0，其余警告 58 条。构建仍会提示 CSS 压缩和产物体积警告。

用 `node.exe node_modules/vite/bin/vite.js preview --port 31994 --host 127.0.0.1 --strictPort` 预览生产构建，在临时 Chrome 配置中导入五条演练任务。验证了四种筛选、进度显示、归档排除、点击定位、清空旧勾选、勾选最后一步后的视图变化以及空结果恢复。预览和临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求评审台展开「待复测队列」。[需求评审台](http://127.0.0.1:3000/#/review)
