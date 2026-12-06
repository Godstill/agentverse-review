# 从任务详情返回批次明细 v0.50.0

展开「查看本批任务结果」并打开任务。在「当前需求」旁点击「返回本批任务结果」，页面会展开明细并聚焦该任务所在行。如果任务行被「本批任务状态」筛选隐藏，焦点会落在明细标题，方便从那里继续查阅。返回操作只移动页面位置和焦点，保留当前任务和筛选。

从普通任务列表或验收队列打开任务、新建需求或开始另一批生成后，旧批次的返回入口会消失。

## 阅读代码

1. 从 `openTask` 开始，看页面如何在选择任务时记录来源批次，并用当前任务编号和批次编号判断是否显示返回按钮。[评审台页面](../../../src/common/features/requirement-review/components/requirement-review-page.tsx)
2. 查看 `returnToBatch` 如何重新展开明细，并根据当前显示的任务行设置焦点。[批次明细组件](../../../src/common/features/requirement-review/components/review-acceptance-summary-batch-results.tsx)
3. 查找 `supports returning from tasks`，跟着页面测试阅读批次恢复、筛选和往返导航的完整操作。[页面测试](../../../src/common/features/requirement-review/components/__tests__/requirement-review-page.test.tsx)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。18 个测试套件、282 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。Vite 仍报告已有的 CSS 压缩和产物体积警告。

通过 `vite preview --port 32033 --host 127.0.0.1 --strictPort` 预览生产构建，在独立 Chrome 会话中用 390×760 视口验证。折叠明细再返回时，明细会展开并滚动到长列表中的来源行。状态筛选隐藏该行时，页面会滚动并将焦点移到明细标题。两条路径都保留四类筛选，工作区和批次记录逐字节一致，浏览器未发出模型请求。

预览进程已停止，测试脚本和配置已清理。命令策略拦截了清理临时 Chrome 配置目录的操作，隔离的配置仍留在系统临时目录下。

## 本地运行

执行 `.\start-review.cmd`，从评审台的最近摘要批次打开任意任务，再点击「返回本批任务结果」。也可先折叠批次明细，再使用返回按钮。[需求评审台](http://127.0.0.1:3000/#/review)
