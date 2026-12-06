# React Hook 依赖修复 v0.25.1

清理全项目 12 条 `react-hooks/exhaustive-deps` 警告。覆盖聊天发送、讨论成员和标题同步、HTML 预览、工具连接、扩展清理、输入框自动高度和消息滚动。

- 自动标题会取当前会话的第一条普通消息。输入框测量使用组件当前的 DOM 节点，外部引用变动后仍可测量高度。[讨论列表](../../../src/common/features/discussion/components/list/discussion-list.tsx) · [自动调整输入框](../../../src/common/components/ui/auto-resize-textarea.tsx)
- HTML 预览在注册 iframe 时使用当前回调。命令式发送和追加消息访问当前处理函数。[HTML 预览](../../../src/common/features/world-class-chat/components/world-class-chat-html-preview.tsx) · [聊天容器](../../../src/common/features/world-class-chat/world-class-chat-container.tsx)
- MCP 工具列表随连接变动更新，卸载扩展时清理仍活跃的扩展。消息自动滚动跟踪会话和同步回调。[工具 Hook](../../../src/common/hooks/use-all-tools.ts) · [扩展 Hook](../../../src/core/hooks/use-extensions.ts) · [自动滚动 Hook](../../../src/core/hooks/useAutoScroll.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

全量 ESLint 的 Hook 依赖警告从 12 条降到 0 条，警告总数从 70 条降到 58 条，错误为 0 条。构建和 TypeScript 检查通过，16 个测试套件共 222 项通过。构建仍会提示 CSS 压缩和产物体积警告。

用 `node.exe node_modules/vite/bin/vite.js preview --port 31992 --host 127.0.0.1 --strictPort` 预览生产构建，在临时 Chrome 配置中加载演练数据。验证了切换会话与自动标题、消息滚动和回到底部、输入框随多行内容伸缩，以及 HTML 在预览和源码页签之间切换后重新加载。

## 本地运行

运行 `.\start-review.cmd`，打开专家讨论或一体化 Agent 的 HTML 预览。[专家讨论](http://127.0.0.1:3000/#/chat)
