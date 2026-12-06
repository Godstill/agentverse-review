# 重试本批失败项 v0.42.0

批量生成结束后，展开「查看本批任务结果」，点击「重试本批失败项」。按钮上的数量是当前筛选范围内仍可生成的失败任务数。只要任务仍符合条件，即使已取消勾选，也可以通过这个入口重试。

未开始的任务保留原有勾选，可通过常规批量入口继续生成。模型配置缺失时会显示原有提示，本批明细和交付简报仍可查看。成功启动重试后，明细与简报会跟踪新一批的结果。

## 阅读代码

1. 看 Hook 如何把本批失败项与当前可见任务相匹配，再读取最新验收记录建立请求目标。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
2. 看明细区怎样展示可重试数量，提交后怎样沿用批量进度和简报。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx)
3. 对照页面回归测试中的筛选、缺少模型配置和未开始任务保留场景。[页面测试](../../../src/common/features/requirement-review/components/__tests__/requirement-review-page.test.tsx)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。17 个测试套件、271 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32018 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中模拟一项保存、一项失败和一项未开始。核对了筛选隐藏时禁用重试、取消失败项勾选后仍可单独重试，以及未开始项保留勾选。关闭合成中转站后点击重试，确认原进度、明细和预览保留且没有请求。恢复配置后只请求失败项，新批下载与预览逐字节一致。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在批量生成摘要的结果区查看可重试的失败任务。[需求评审台](http://127.0.0.1:3000/#/review)
