# 复制交付简报 v0.35.0

在「需求任务」打开「预览筛选交付简报」，勾选本次要交付的任务后点击「复制 Markdown」。页面显示「已复制 Markdown。」后，可以将内容粘贴到消息或文档。剪贴板里的内容和当前预览、下载的 Markdown 一致。

浏览器拒绝写入剪贴板时，页面会提示手动选取预览原文，也可以继续使用「下载 Markdown」。清空选择会禁用复制。改变勾选或重新打开预览会清除上一次复制的提示。

## 阅读代码

1. 从对话框的复制按钮跟到剪贴板调用。看异步写入时怎样保留当次文本，并在勾选变化后丢弃旧提示。[交付简报对话框](../../../src/common/features/requirement-review/components/review-acceptance-brief-preview.tsx)
2. 看预览、复制及下载如何共用同一份 Markdown。文档服务负责把勾选的任务按原顺序拼接成简报。[文档服务](../../../src/common/features/requirement-review/services/review-document.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。Jest 通过 17 个测试套件、267 项测试，其中 4 项覆盖剪贴板成功、权限拒绝、接口缺失和选择变化后的异步反馈。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32005 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中导入虚构任务。实际读回剪贴板时，Windows 将换行转为 CRLF。统一换行后，复制的文本与勾选预览逐字符一致，下载文件与预览逐字节一致。还验证了模拟拒绝后的提示和下载、空选禁用、旧反馈清除、窄屏和键盘焦点。演练期间任务数据保持原样且没有模型请求。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，筛选已完成验收的任务并打开简报预览。[需求评审台](http://127.0.0.1:3000/#/review)
