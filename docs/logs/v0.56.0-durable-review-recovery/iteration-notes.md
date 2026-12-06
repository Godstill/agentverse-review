# 首轮评审恢复与幂等提交 v0.56.0

后端化第 2 轮加入步骤恢复和幂等提交。独立评审的草稿保存后，SQLite 中已有下一步审查需要的输入，Worker 可以从该步骤继续。评审失败后，任务页中的重试重新排队同一个任务 ID，并使用已经保存的草稿。单次自审的草稿和意见在一次模型调用后一起提交，失败时重试这一步。

Worker 原子领取任务。租约有效期 15 秒，每 5 秒续约，写结果时再次核对所有权。已知 Worker 退出时，本机服务释放它仍在执行的任务。整个本机服务被强制终止时，新实例在租约到期后接手。同一数据库中的任务按中转配置和模型匹配执行。保存成功的草稿会沿用。如果请求已发出而响应尚未保存就中断，该步骤可能再次调用模型。

## 使用方式

使用 Node.js 24，执行 `.\start-review.cmd` 并通过本机保存的 Responses 中转使用评审台。提交前，页面把本地任务编号持久化并用作幂等键。若提交响应丢失，刷新后可以在原任务里继续提交，服务端会返回已有任务。若已收到模型失败状态，可以在该任务里重试，并继续查询原后台 ID。

客户端向 `POST /api/review-jobs` 发送同一 `Idempotency-Key` 和同一请求内容时可重复获得同一个任务 ID。使用相同键提交不同内容或不同中转配置会返回 `409`。旧客户端可继续省略该请求头。`POST /api/review-jobs/<id>/retry` 用于重试已经失败的任务。

```powershell
$reviewOrigin = 'http://127.0.0.1:3000'
$headers = @{ Origin = $reviewOrigin; 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$body = @{ title = '工位用途'; brief = '详情页原样展示已保存的工位用途。'; mode = 'independent' } | ConvertTo-Json
$first = Invoke-RestMethod -Uri "$reviewOrigin/api/review-jobs" -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $body
$again = Invoke-RestMethod -Uri "$reviewOrigin/api/review-jobs" -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $body
$first.id -eq $again.id
```

本地数据库启动时自动迁移。v0.55.0 的完成结果仍可查询。旧版排队或执行中的记录缺少租约与中转绑定，迁移时标记为失败，保留已有草稿，用户可在原任务里重试。

## 阅读代码

1. 从数据库迁移、幂等唯一索引和租约状态更新开始。[SQLite 存储](../../../server/review-jobs/store.ts)
2. 看启动、重试与查询接口如何唤醒 Worker，以及 Worker 如何续租和续跑已有草稿。[后端 API](../../../server/review-jobs/plugin.ts) · [Worker](../../../scripts/review-jobs/worker.mjs)
3. 看页面如何先持久化任务编号，再提交请求，以及同一个后台任务重试后如何重新查询。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts) · [任务请求客户端](../../../src/common/features/requirement-review/services/initial-review-job-client.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。19 个测试套件、296 项测试通过。ESLint 有 0 个错误、58 条已有警告，Hook 依赖警告 0 条。

在仓库外使用隔离 SQLite、本机模拟 Responses 和两个 Vite 预览实例进行接口冒烟。两个实例同时提交相同键和内容，返回同一个任务 ID，SQLite 只有一条记录。相同键配不同内容返回 `409`。持有执行权的 Worker 挂起评审请求 17 秒，另一个实例没有重复执行。强制停止两个服务进程，在同一数据库重新启动一个实例，观察到 Worker 在租约到期后自动发出评审请求，沿用已保存的草稿，全程只发出一次分析请求。

模拟独立评审返回 `503`，确认任务写入失败状态。两个客户端同时重试，原 ID 保留，模型调用总计一次分析、两次评审。模拟单次自审返回 `429` 后，原任务重试完成。隔离 SQLite 也验证了旧库迁移，以及过期 Worker 的结果写入被拒绝。

Chrome 加载生产构建后，拦截并丢弃第一次提交的 `202` 响应。刷新并在同一任务内重试，浏览器发出两次提交且幂等键相同，后台模型只调用一次，页面保存一份 v1。冒烟请求均在本机模拟服务完成，临时数据库、脚本和浏览器配置已清理。
