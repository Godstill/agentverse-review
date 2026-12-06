# 按任务选择交付简报 v0.34.0

在「需求任务」中设好筛选条件，点击「预览筛选交付简报」。对话框默认选中当前范围内全部已完成验收的任务。可逐项取消勾选，也可先「取消全选」，再勾选本次需要交付的任务。同名任务会显示任务编号。

勾选变化会立即更新 Markdown。点击「下载 Markdown」保存预览中的内容。清空选择后，下载按钮会禁用。重新打开预览会按当前筛选范围重新全选。「导出筛选交付简报」会直接下载范围内的全部已完成验收任务。

## 阅读代码

1. 查看预览对话框如何在打开时初始化勾选，以及勾选改变时怎样更新预览。[交付简报对话框](../../../src/common/features/requirement-review/components/review-acceptance-brief-preview.tsx)
2. 了解工作台如何根据归档状态、标题和验收进度得到候选任务。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
3. 查看文档服务怎样在打开时生成每项任务的内容，以及按原任务顺序拼接选中内容。预览和直接导出共用格式化逻辑。[文档服务](../../../src/common/features/requirement-review/services/review-document.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。Jest 通过 16 个测试套件、263 项测试。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32004 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中导入虚构任务。核对了默认勾选范围和顺序、单项切换、空选禁用、重新打开恢复全选，以及直接导出完整范围。部分选中时下载的文件与预览逐字节一致。还验证了 Escape 后焦点回到入口、375 像素宽视口、工作区数据未变且没有模型请求。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求任务列表筛选已完成验收的任务并打开简报预览。[需求评审台](http://127.0.0.1:3000/#/review)
