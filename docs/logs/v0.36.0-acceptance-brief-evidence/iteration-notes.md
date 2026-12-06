# 交付简报附验收证据 v0.36.0

在「需求任务」打开「预览筛选交付简报」，勾选本次要交付的任务，再勾选「附上验收证据链接」。所选任务会增加「验收证据链接」章节，按验收项列出当前通过记录中的有效 HTTP 或 HTTPS 链接。当前没有有效链接的任务会显示「暂无证据链接。」。

复制和下载使用更新后的预览。关闭并重新打开预览时，附证据选项默认关闭。直接导出仍使用精简的简报格式。

## 阅读代码

1. 查看对话框如何把「附上验收证据链接」交给文档生成函数，以及怎样同步预览、复制和下载。[交付简报对话框](../../../src/common/features/requirement-review/components/review-acceptance-brief-preview.tsx)
2. 查看文档服务如何从通过记录中提取证据链接，按选定任务拼接到简报。[文档服务](../../../src/common/features/requirement-review/services/review-document.ts)
3. 查看验收服务如何识别当前通过记录，并验证 HTTP 或 HTTPS 链接。[验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。Jest 通过 17 个测试套件、268 项测试。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32007 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中导入虚构任务。核对了默认简报、当前链接、历史链接排除、任务筛选、无证据提示及重新打开后复位。下载文件与预览逐字节一致，剪贴板文本统一 Windows 换行后与预览逐字符一致。375 像素宽的视口和 Escape 后的焦点均通过验证，工作区数据保持原样，演练没有发起模型请求。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，打开已完成验收任务的简报预览。[需求评审台](http://127.0.0.1:3000/#/review)
