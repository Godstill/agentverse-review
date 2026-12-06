# 本机转发与真实模型联调

## 完成内容

- 接续“克隆Agent”对话的真实模型验收，使用用户指定的 `gpt-6.1-sol` 和 Responses 接口。
- 真实中转站的 OPTIONS 预检返回 403，且没有 CORS 响应头；服务端 POST 返回 200。新增本机同源转发，解决浏览器的 `Failed to fetch`。
- `start-review.cmd` 调用 PowerShell 启动脚本，从 Windows 用户目录读取配置和 DPAPI 加密凭证。真实密钥只进入服务端进程，不写入源码、浏览器存储或客户端环境变量。
- Vite dev/preview 共用固定转发入口，仅接受本机 Host、同源 Origin、POST 和两条精确 API 路径。上游地址来自本机配置，鉴权由服务端覆盖。
- 页面自动恢复本机配置，刷新无需重填 Key。保存表单时显示完整接口路径，修复根 `/responses` 地址再次保存后变成 `/v1/responses` 的问题。

## 验证

2026-11-18 执行：

- `npm.cmd run build`：通过，包含 `tsc -b`；Vite 构建 7676 个模块。保留上游 CSS 压缩警告和大 chunk 提示。
- `npm.cmd run lint`：通过，0 errors、70 条既有 warnings。
- `npm.cmd test -- --runInBand`：通过，2 个套件、31 项测试。新增 4 项覆盖根接口重复保存、`/v1` 路径、密钥不持久化、占位凭证边界、刷新恢复及停用。
- 仓库外临时目录的模拟上游冒烟：真实运行 CMD → Windows PowerShell → Vite；Responses 与 Chat Completions 的路径、`/v1` 前缀、SSE、服务端鉴权覆盖均通过。foreign/missing Origin、GET、未知路径、查询参数和恶意 Host 均被拒绝。无本机配置时仍能正常启动。临时进程和数据已清理。
- 真实工具回传冒烟：在仓库外临时目录运行 `node responses-tool-smoke.cjs`，直接编译并加载仓库的 `ResponsesModelClient`，经本机转发使用 `gpt-6.1-sol`。第一轮调用 `echo_check`，第二轮带回对应 `call_id` 的工具输出并完成文本回复，结果为 `toolCall=true, toolOutputRoundTrip=true, completed=true`。
- 页面真实流程：使用“图书馆座位预约”示例，初稿、独立评审均成功，两个角色显示 `gpt-6.1-sol`。v1 有 3 条阻塞意见，确认按钮禁用；选择意见返修得到 v2，复评剩余 1 条；再次返修得到 v3，复评无意见，确认按钮可用。回看 v1 后切回 v3，确认成功。
- 页面点击“导出已确认版本”，实际生成 `C:\Users\19261\Downloads\图书馆座位预约-需求评审.md`（9469 bytes）。读取文件核对 `已确认版本：v3`、R1–R4、无待调整条目的评审结论，以及 v2、v3 两轮处理意见，全部通过。浏览器自动化的 download 事件等待超时，已用真实落盘文件验证下载成功。
- 页面刷新后仍显示已确认 v3，三版历史保留，中转站与模型自动恢复。验收截图位于 `C:\Users\19261\.codex\visualizations\2026\11\18\01a1eeb4-c172-7223-bbfb-fabeee034e38\review-approved.jpg`。浏览器配置、下载与临时冒烟文件均位于仓库外；临时工具冒烟脚本已清理。
- 扫描 `src`、`scripts`、`dist`，未发现用户真实密钥；`git -c core.safecrlf=false diff --check` 通过。

## 本地运行

在项目目录运行 `./start-review.cmd`，打开 <http://127.0.0.1:3000/#/review>。本机配置文件位于 `%LOCALAPPDATA%\AgentVerseReview\relay-config.json`，包含 `endpoint`（完整接口地址）、`model`、`protocol` 和 `credential`（DPAPI SecureString XML 的绝对路径）。加密凭证保存在同目录的 `relay-key.xml`，只能由原 Windows 用户在原机器解密。

已有服务运行时启动脚本复用该服务；更新本机配置后需关闭原服务再启动。未保存本机配置时，可在页面手工填写允许跨域的供应商接口。

本次交付范围是独立本地工作台。无数据库结构变更、远程 migration、线上部署或 npm 包发布；未提交或推送代码。
