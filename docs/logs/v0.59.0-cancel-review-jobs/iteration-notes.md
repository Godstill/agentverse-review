# 停止后台评审 v0.59.0

使用 Node.js 24 和本机 Responses 中转启动评审台。后台任务处于排队或运行时，可以在任务详情中点击「停止后台评审」。停止后保留同一个任务 ID 和执行记录，状态为「已停止」。可以归档该任务，也可以新建任务重新评审。

本机同源接口 `POST /api/review-jobs/<id>/cancel` 返回任务当前状态。重复停止返回同一结果。如果任务已先完成或失败，接口返回该状态。

SQLite 在同一事务中更新任务状态、撤销执行权并标记仍在运行的尝试。排队任务停止后无法再被领取，已经发出的请求会在 Worker 下一次续租失败后中断。续租间隔为 5 秒，取消先于结果保存时，旧 Worker 的结果无法写入。已经发生的模型消耗取决于中转站的计量。

本机服务首次打开旧 SQLite 文件时自动升级。历史任务、幂等键及其执行记录随数据库迁移保留。

## 本地验证

```powershell
pnpm run lint
pnpm run build
pnpm run test --runInBand
pnpm run test:review-jobs
```

Windows 隔离环境通过类型检查、生产构建及 19 个 Jest 套件的 300 项测试。ESLint 为 0 个错误、58 条已有警告。后端 Node 测试报告 7 项通过，包含集成测试容器、4 个端到端场景和 2 个旧库迁移场景。

测试在两个本机 Vite 实例中发起请求并模拟 Responses 服务。排队任务停止后模型调用为 0，运行中的请求即使尚未收到响应头也会断开。重复停止返回同一结果，较早完成的任务保留结果，停止任务释放执行槽后下一条任务正常完成。重启服务后仍能查询停止状态。两项迁移测试验证 v0.55.0 的重试路径，以及 v0.58.0 的历史尝试、幂等键和草稿保留，并验证已停止任务拒绝旧 Worker 的迟到写入。

使用隔离 Chrome 配置打开评审台，从页面提交示例需求，点击「停止后台评审」。模拟 Responses 确认连接断开，刷新页面后仍可查看原任务的手动停止记录，归档入口也已恢复。浏览器配置和临时数据库已清理。

## 阅读代码

1. 查看同源检查、停止请求与返回状态。[本机任务 API](../../../server/review-jobs/plugin.ts)
2. 查看事务、兼容迁移和写入如何检查 Worker 的执行权。[SQLite 存储](../../../server/review-jobs/store.ts)
3. 查看续租失败如何中止本机请求，以及中转如何关闭仍在等待响应头的上游连接。[Worker](../../../scripts/review-jobs/worker.mjs) · [Responses 运行时](../../../scripts/local-review-runtime.mjs) · [中转代理配置](../../../vite.config.ts)
4. 查看工作台如何根据后台状态更新任务详情。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
