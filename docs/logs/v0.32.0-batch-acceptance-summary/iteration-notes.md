# 批量生成验收交付摘要 v0.32.0

在「需求任务」选择「未归档」，把「验收进度」切换到「验收完成」。勾选还没有摘要的任务，再点击「批量生成验收交付摘要」。Agent 按勾选顺序逐项请求，成功后立即保存，可继续导出筛选交付简报。

生成前和保存前都会核对当前验收记录。发生变化或已经有摘要的任务会跳过。失败项保持勾选，可直接重试。已有摘要显示在任务列表中，需要更新时可打开对应任务单独重新生成。

批量与单项生成共用评审模型设置及请求字段。每次请求使用对应任务的验收条件、通过备注和相关修复记录。

## 阅读代码

1. 看同一个任务列表怎样呈现批量确认和批量生成摘要。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx)
2. 看工作台怎样逐项请求、检查和保存，同时更新批量进度。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
3. 看每份验收摘要的输入范围、读取校验和保存规则。[摘要服务](../../../src/common/features/requirement-review/services/review-acceptance-summary.ts) · [模型管理器](../../../src/common/features/requirement-review/managers/review-model.manager.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查均通过。Jest 通过 16 个测试套件、262 项测试。ESLint 共 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `scripts/start-review.ps1 --port 32000 --strictPort` 启动演练实例，在隔离的 Chrome 中导入一条虚构任务。通过本机保存的 Responses 中转站实际调用 `gpt-6.1-sol`，返回 HTTP 200。核对了请求字段、刷新后摘要与验收证据和历史的保留，以及 Markdown 简报中的摘要。演练实例已停止，临时文件已清理。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32001 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中模拟首项成功、次项返回空摘要。核对了首项保存、失败项保留勾选、重试只请求失败项、已有摘要和未选任务保留，以及刷新和导出。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，进入需求评审台并筛选已完成验收的任务。[需求评审台](http://127.0.0.1:3000/#/review)
