# 投递版与面试案例 v0.59.1

README 开头增加上游署名、二次开发模块和无需 API Key 的复现入口。面试材料以两个场景说明 Worker 跨进程恢复，以及单次自审和独立评审的质量与 Token 取舍。评测结果附上逐案 JSON，内容来自已有合成需求案例运行。[面试案例](../../interview/agent-review-cases.md) · [逐案评测结果](../../../agentverse-review-eval-v0.53.0-holdout.json)

## 分发与验证

投递版包括工作区清单、锁文件、源码、测试、CI 和 MIT 许可证。从仓库克隆或下载后，使用 Node.js 24 和 pnpm 11.25.0 安装及验证。

公开仓库从已验证的二创源码快照开始，保留上游的 MIT 许可证与署名。[AgentVerse 上游基线 `3c17c54`](https://github.com/Peiiii/AgentVerse/commit/3c17c5482014cbff2e4968e7b5434f1ef5eec183)

```sh
pnpm install --frozen-lockfile
pnpm run lint
pnpm run build
pnpm run test --runInBand
pnpm run test:review-jobs
```

Worker 检查使用本机模拟中转和临时 SQLite，验证过程无需设置真实模型凭证。

从 Windows 系统临时目录中的干净源码副本冻结安装通过，锁文件未变动。构建、类型检查、300 项 Jest 测试和 7 项后端测试报告均通过。ESLint 为 0 个错误、58 条已有警告。
