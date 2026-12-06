# 验收用例 Agent v0.10.0

在已确认任务的「验收清单」点击「生成验收用例」。验收用例 Agent 读取确认稿的摘要、需求、验收条件和已写入草稿的用户答复，为每个需求生成一个人工验收场景，包括操作步骤和预期结果。生成走统一中转站。按角色直连时复用评审模型配置。

程序校验需求编号、步骤和预期结果，覆盖完整后才保存。可重新生成用例，生成失败时可继续查看上次成功结果。验收统计读自用户填写的实际结果。归档仍可查看既有用例，Markdown 和 JSON 备份随任务保存用例。

本机转发使用 Node 的 HTTP 或 HTTPS Agent 读取启动进程的代理环境变量。经代理访问中转站时，按本机网络配置设置 `HTTPS_PROXY` 或 `HTTP_PROXY`，并在 `NO_PROXY` 中保留本机地址。

## 阅读代码

- [模型管理器](../../../src/common/features/requirement-review/managers/review-model.manager.ts) 组装确认稿并请求模型。
- [用例校验](../../../src/common/features/requirement-review/services/review-acceptance-cases.ts) 校验模型返回和导入备份中的用例，按需求顺序整理。
- [评审状态](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts) 控制何时可以生成及保存，并将结果交给 [验收清单](../../../src/common/features/requirement-review/components/review-acceptance-checklist.tsx) 展示。

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

构建和 TypeScript 检查通过。Lint 为 0 个错误、70 条既有警告。11 个测试套件共 125 项测试通过。

隔离浏览器导入两条已确认的阅读打卡需求。先用模拟流式响应验证乱序编号能按需求归位，缺少用例时保留上次成功结果。随后用本机转发和现有代理发出实际 Responses 请求，`gpt-6.1-sol` 返回 HTTP 200 并生成两条用例。已核对仅发送确认稿与已应用的答复，刷新、Markdown 导出、JSON 导入恢复和归档查看都可复现，原有验收结果得到保留。

## 本地运行

运行 `.\start-review.cmd`，打开已确认任务的最新版本，在「验收清单」生成用例。手动执行后填写验收结果。[需求评审台](http://127.0.0.1:3000/#/review)
