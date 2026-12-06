# 验收交付简报 v0.21.0

在左侧「需求任务」选择归档状态、输入标题关键词或选择验收进度，然后点击「导出筛选交付简报」。下载的 `验收交付简报.md` 按任务列表顺序汇总完成验收的任务。每项显示任务编号、确认版本、验收完成时间、通过项数和已保存的交付摘要。

未生成摘要的已完成任务也会进入简报，同时提示摘要尚未生成。当前筛选范围内没有已完成验收的任务时，按钮不可用。导出使用本地已保存记录。

## 阅读代码

1. 从任务列表的导出入口跟到工作台，看归档范围、标题和验收进度如何决定导出的任务。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx) · [工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
2. 看任务阶段和简报导出如何共用通过项与完成时间的判断。[验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts) · [工作区服务](../../../src/common/features/requirement-review/services/review-workspace.ts)
3. 看完整报告与交付简报如何复用摘要格式。[Markdown 导出](../../../src/common/features/requirement-review/services/review-document.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

构建和 TypeScript 检查通过，12 个测试套件的 199 项测试通过。Lint 无错误，保留 70 条已有警告。构建仍会提示 CSS 压缩和产物体积警告。

用 `node.exe node_modules/vite/bin/vite.js preview --port 31986 --host 127.0.0.1 --strictPort` 预览生产构建。在临时目录中用 Chrome 导入演练任务，验证了下载文件名及内容、标题筛选、验收进度筛选、归档切换和空结果。临时文件已清理，预览服务已停止。

## 本地运行

运行 `.\start-review.cmd`，在左侧「需求任务」中调整筛选条件。[需求评审台](http://127.0.0.1:3000/#/review)
