# 复测建议 Agent v0.18.0

在待复测条目点击「生成复测建议」。Agent 读取当次需求编号、标题、验收条件、已保存的失败备注和修复说明，生成可人工执行的步骤及预期结果。生成走统一中转站，按角色直连时复用评审模型设置。

通过格式校验后，建议与模型信息会保存到本轮失败记录。重新生成失败时，可继续查看上次成功的建议。修改已保存的修复说明或撤回复测交接后，可根据新的记录生成建议。保存实际结果时，复测建议随原失败进入历史。

建议可在归档中查看。单任务和跨任务问题清单包含当前失败项的建议，确认版本的 Markdown 与 JSON 备份可保留当前及历史建议。

## 阅读代码

- [验收清单](../../../src/common/features/requirement-review/components/review-acceptance-checklist.tsx) 显示生成入口、建议和复测历史。
- [工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts) 发起生成请求并在响应返回后检查失败记录是否仍然有效。
- [模型管理器](../../../src/common/features/requirement-review/managers/review-model.manager.ts) 组装单条需求的复测资料并调用现有模型服务。
- [复测建议校验](../../../src/common/features/requirement-review/services/review-retest-advice.ts) 校验模型和备份中的步骤及预期结果。
- [验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts) 在保存时验证当次交接和失败记录，并管理建议的历史。

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

构建与 TypeScript 检查通过，11 个测试套件的 171 项测试通过。Lint 无错误，保留 70 条已有警告。构建仍会提示 CSS 压缩和产物体积警告。

使用 `scripts/start-review.ps1 --port 31982 --strictPort` 启动测试实例，在临时目录用 Chrome 演练需求完成冒烟测试。已保存的中转站通过 Responses 接口调用 `gpt-6.1-sol`，返回 HTTP 200。核对了请求字段、失败状态、异常重新生成、刷新和归档、单任务和批量导出、复测历史及 JSON 恢复。异常响应使用浏览器拦截模拟。

## 本地运行

运行 `.\start-review.cmd`。从左侧待复测队列进入条目，点击「生成复测建议」，按照实际操作保存复测结果。[需求评审台](http://127.0.0.1:3000/#/review)
