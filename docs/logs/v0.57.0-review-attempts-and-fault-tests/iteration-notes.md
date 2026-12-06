# 评审执行记录与故障测试 v0.57.0

后端化第 3 轮记录每个后台评审阶段的执行尝试。分析、单次自审和独立评审各自记录开始、结束、耗时、输入和输出 Token，以及结果或失败原因。阶段结果和成功或失败记录在同一 SQLite 事务更新，防止任务已完成而日志仍显示运行中。Worker 放弃任务或租约过期后被接手时，旧尝试会被标记为中断。续跑同一任务会追加新的尝试，便于从一个任务 ID 还原整个过程。

## 使用方式

使用 Node.js 24 和已保存的本机 Responses 中转，执行 `.\start-review.cmd`。后台任务详情的「查看执行记录」可按阶段查看每次尝试。打开后可以用「刷新记录」重新查询。也可以复制当前需求的后端任务 ID，调用本机查询接口。

```powershell
$reviewOrigin = 'http://127.0.0.1:3000'
$jobId = '<当前需求的后端任务 ID>'
Invoke-RestMethod -Uri "$reviewOrigin/api/review-jobs/$jobId/attempts"
```

接口遵循任务 API 的本机同源规则。旧任务可查到空记录。中转站省略用量时，Token 显示为未知。中断记录的结束时间是服务发现中断的时间，实际执行耗时和 Token 为未知。错误原因使用规范化的提示。记录不含需求正文、模型原始回复或凭证。

## 自动化验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
npm.cmd run test:review-jobs
```

生产构建和 TypeScript 检查通过。19 个 Jest 套件、297 项测试通过，另有三个故障场景全部通过。ESLint 有 0 个错误、58 条已有警告，Hook 依赖警告 0 条。

故障测试启动真实 Vite 本机 API、Node Worker 和临时 SQLite，用模拟 Responses 服务验证三个场景。

- 并发重复提交使用同一幂等键，只返回一个任务 ID，只有一次模型尝试。同键改内容返回 `409`。
- 模型已返回流头却停止发送，任务写入 `timeout` 和耗时。重试沿用原 ID，并保留失败记录。
- 独立评审进入第二步后终止服务进程。用原数据库重启后只补跑评审。记录显示分析成功、首次评审中断和重新评审成功。

故障测试使用系统临时目录和临时端口，由脚本创建和清理。测试通过 `AGENT_REVIEW_MODEL_TIMEOUT_MS` 缩短超时窗口，正常后台模型请求默认超时 90 秒。

Chrome 使用隔离的本机模拟 API 加载生产构建。执行记录关闭时没有发起查询，首次展开和点击刷新分别发起一次 GET。成功、超时和中断均按实际返回内容展示，Token 为 0 与用量未记录可以区分。刷新后显示了新增的记录。浏览器配置和模拟服务已清理。

## 真实中转验证

通过本机保存的 `gpt-6.1-sol` 中转提交一条虚构的预约编号展示需求，选择单次自审。查询同一个任务 ID 的 `/attempts`，获得一条成功记录，阶段耗时 **9.416 秒**，输入 **487 Token**，输出 **217 Token**。真实联调使用独立临时库，进程与临时文件已清理。

## 阅读代码

1. 查看 `beginAttempt`、阶段结果提交、租约接管和尝试记录查询。[SQLite 存储](../../../server/review-jobs/store.ts) · [本机 API](../../../server/review-jobs/plugin.ts)
2. 查看 Worker 怎样记录耗时、模型用量和错误类型。[Worker](../../../scripts/review-jobs/worker.mjs) · [Responses 运行时](../../../scripts/local-review-runtime.mjs)
3. 阅读进程重启前后的请求次数与日志断言。[故障集成测试](../../../scripts/review-jobs/reliability.test.mjs)
4. 看页面如何只在打开或主动刷新时查询记录，以及怎样展示未知用量。[执行记录组件](../../../src/common/features/requirement-review/components/review-job-attempts.tsx)
