# 首轮评审后端任务 v0.55.0

后端化的第 1 轮将首轮评审接入本机任务执行。使用已保存的 Responses 中转启动时，评审台先创建后端任务，再按任务 ID 查询状态。SQLite 保存排队、执行和结果。独立 Node Worker 线程调用现有模型管理器，单次自审执行一次请求，独立评审先保存初稿，再调用评审角色。获得完整结果后，浏览器将 v1 纳入原有工作区并按确认规则展示。

页面刷新后会重新查询原来的任务 ID。页面关闭时，任务由仍在运行的本机服务继续处理。直接配置模型、临时修改本机中转的模型 ID 或使用 Chat Completions 时，评审台走原有浏览器流程。后续澄清、返修与验收仍在评审台内操作。当前阶段验证服务重启后能查询已完成结果，运行中断的步骤续跑和幂等提交在第 2 轮交付。

## 本地运行

使用 Node.js 24，在项目根目录执行 `.\start-review.cmd`。在已配置本机 Responses 中转的评审台提交需求，即可从当前需求查看后端任务 ID 和进度。默认数据库在 `%LOCALAPPDATA%\AgentVerseReview\review-jobs.sqlite`。隔离测试可将 `AGENT_REVIEW_JOBS_DB` 指向仓库外的文件。

本机 API `POST /api/review-jobs` 接收 `title`、`brief` 和 `mode`，返回 `202` 与任务 ID。`GET /api/review-jobs/<id>` 返回排队、执行阶段、成功版本或失败信息。入口绑定本机回环地址，提交仅接受同源请求。浏览器提交的内容和返回值不包含真实中转密钥。

```powershell
$reviewOrigin = 'http://127.0.0.1:3000'
$job = Invoke-RestMethod -Uri "$reviewOrigin/api/review-jobs" -Method Post -Headers @{ Origin = $reviewOrigin } -ContentType 'application/json; charset=utf-8' -Body (@{
    title = '工位用途登记'
    brief = '员工填写工位用途，保存成功后详情显示已保存的用途。'
    mode = 'independent'
} | ConvertTo-Json)
Invoke-RestMethod -Uri "$reviewOrigin/api/review-jobs/$($job.id)"
```

## 阅读代码

1. 看浏览器怎样提交首轮任务、存任务 ID、查询阶段并同步 v1。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
2. 对照任务接口的校验和 SQLite 里的状态迁移。[本机 API](../../../server/review-jobs/plugin.ts) · [SQLite 存储](../../../server/review-jobs/store.ts)
3. 看 Worker 怎样领取任务、保存初稿并复用模型调用与结果校验。[Worker 入口](../../../scripts/review-jobs/worker.mjs) · [模型管理器](../../../src/common/features/requirement-review/managers/review-model.manager.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。19 个测试套件、295 项测试通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

在仓库外启动隔离 SQLite、生产 Vite 预览和 Chrome，使用本机模拟 Responses 服务。浏览器提交独立评审，在分析阶段刷新后继续查询相同任务 ID。Node Worker 按分析、独立评审两个阶段发出请求，版本结果进入页面且可人工确认。另提交单次自审，Worker 只发出一次请求。预览进程重新启动后，两个完成结果仍能通过原 ID 查到。测试共收到两次浏览器任务提交和三次 Worker 模型请求。

用本机保存的 `gpt-6.1-sol` 中转向 `POST /api/review-jobs` 提交一条虚构的工单编号展示需求，再通过 `GET` 轮询。观察到排队、分析、评审、成功，约 11.16 秒后返回已评审稿，包含两个需求条目。真实请求与 Chrome 冒烟都使用仓库外的临时库，测试后清理。
