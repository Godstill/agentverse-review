# 筛选交付简报预览 v0.33.0

在「需求任务」按归档状态、标题或验收进度筛选，再点击「预览筛选交付简报」。预览只收录筛选范围内已完成验收的任务，缺少摘要的任务会显示「尚未生成交付摘要。」。

预览呈现可选中的 Markdown 原文。点击「下载 Markdown」会保存眼前这份文本。关闭预览后，可以调整筛选或生成缺失的摘要，再次打开时会读取当前结果。「导出筛选交付简报」仍可一步下载当前简报。

## 阅读代码

1. 从任务列表的预览入口开始，观察对话框打开时如何保存文本，再回到页面查看数据接口的连接方式。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx) · [评审台页面](../../../src/common/features/requirement-review/components/requirement-review-page.tsx)
2. 查看工作台 Hook 怎样确定当前筛选范围内已完成验收的任务。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
3. 阅读 Markdown 生成和下载函数，核对预览和直接导出共用的文档格式。[文档服务](../../../src/common/features/requirement-review/services/review-document.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。Jest 通过 16 个测试套件、262 项测试。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32003 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中导入虚构任务。验证了标题和归档筛选、未完成任务排除、缺摘要提示和空范围禁用。预览中的下载和原有直接导出都与预览逐字节一致。验证了 Escape 关闭后焦点回到入口、375 像素宽视口中的对话框，以及预览期间任务数据保持原样且没有模型请求。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求任务列表中筛选已完成验收的任务。[需求评审台](http://127.0.0.1:3000/#/review)
