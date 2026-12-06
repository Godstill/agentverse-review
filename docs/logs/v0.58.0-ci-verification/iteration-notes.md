# 自动化验证 v0.58.0

新增 GitHub Actions `CI` 工作流。发起或更新 PR、推送到 `main` 或 `master` 时，Windows 和 Ubuntu 运行器分别使用 Node.js 24、pnpm 11.25.0，从锁文件安装依赖，再执行 ESLint、生产构建、Jest 和后端故障测试。也可以在 Actions 页面手动触发。

故障测试启动隔离 SQLite、真实本机 API 和 Worker，用模拟 Responses 复现并发重复提交、模型超时、Worker 中断后恢复。运行需要的模型请求由模拟服务处理，数据库和静态测试数据写入系统临时目录。构建中的 `tsc -b` 执行 TypeScript 检查。

Ubuntu 验证发现，继承的小写 `no_proxy` 能覆盖测试子进程的大写 `NO_PROXY`，导致模拟请求命中系统代理。测试子进程同时设置这两个变量，使 Worker 直连本机模拟服务。

干净安装暴露了 pnpm 11 对四个依赖安装脚本的待定状态。工作区显式跳过 `@tailwindcss/oxide`、`esbuild`、`sharp` 和 `workerd` 的安装脚本，保留锁文件提供的平台二进制依赖。

工作流权限为只读，三个 Actions 依赖固定到发布版本对应的完整提交。各检查有独立步骤，失败时可在运行记录展开相应日志。[工作流格式](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax) · [权限和版本固定](https://docs.github.com/en/actions/reference/security/secure-use)

## 本地复现

使用 Node.js 24 和 pnpm 11.25.0，在项目根目录运行同一组命令。

```sh
pnpm install --frozen-lockfile
pnpm run lint
pnpm run build
pnpm run test --runInBand
pnpm run test:review-jobs
```

`pnpm run test --runInBand` 将参数直接交给 Jest。后端故障测试可单独执行，临时端口和数据由测试脚本管理。

## 验证结果

在 Windows 本机和 Ubuntu WSL 的系统临时目录分别从干净源码安装。两边的冻结安装、类型检查和生产构建均通过，锁文件未变动。ESLint 都报告 0 个错误和 58 条已有警告，Jest 各通过 19 个套件、297 项测试。

修正代理环境变量后，两边的 Worker 故障测试均通过。三项场景验证了重复提交只执行一次、超时后用原任务 ID 重试，以及 Worker 重启后从已保存初稿恢复。

工作流通过 `actionlint 1.7.12`。首次 GitHub 托管运行待包含本次变更的 PR 或主分支推送触发。

## 阅读代码

1. 查看安装顺序、触发事件、验证步骤与依赖脚本设置。[CI 工作流](../../../.github/workflows/ci.yml) · [工作区配置](../../../pnpm-workspace.yaml)
2. 查看构建、Jest 和故障测试各自的命令入口。[项目命令](../../../package.json)
3. 检查 Worker 重启和超时断言怎样复用真实执行路径。[故障集成测试](../../../scripts/review-jobs/reliability.test.mjs)
