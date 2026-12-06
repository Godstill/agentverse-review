# 首轮可选单次自审 v0.54.0

新建需求的「首轮评审方式」可以选择「单次自审」。分析 Agent 在一次模型调用中返回初稿、澄清问题和自审意见。通过草稿和意见的结构校验后，页面一起保存 v1 的两部分结果。默认的「独立评审」分别调用分析和评审角色。

单次自审使用分析模型，在当前任务保存已选方式。模型请求失败可从「重试单次自审」继续，刷新后仍可重试原任务。v1 的意见区标为「自审意见」。应用澄清答复或按意见返修后，生成的新版本由独立评审角色复核。所有确认仍由用户操作，关键问题、待应用答复和阻塞意见依照确认门槛处理。

JSON 备份记录明确选择的方式，旧任务按独立评审处理。导出的已确认 Markdown 会标明首轮采用单次自审，方便核对 v1 的意见来源和后续复评记录。

## 阅读代码

1. 看新建表单怎样选择首轮方式，以及页面怎样显示版本的意见来源。[评审页面](../../../src/common/features/requirement-review/components/requirement-review-page.tsx)
2. 看 `start` 如何分派首轮请求，模型失败后怎样按已保存的方式重试。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
3. 查看 `analyzeAndSelfReviewRequirement` 如何复用生产调用和对照评测使用的同一组提示词与结果校验。[模型管理器](../../../src/common/features/requirement-review/managers/review-model.manager.ts)
4. 查看任务方式如何在备份导入时校验，以及确认稿如何标明意见来源。[JSON 备份](../../../src/common/features/requirement-review/services/review-backup.ts) · [Markdown 导出](../../../src/common/features/requirement-review/services/review-document.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。19 个测试套件、291 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，Hook 依赖警告 0 条。

在仓库外通过 Node 启动临时 Chrome 和同源模拟 Responses 服务，加载生产构建。模拟首次请求失败后刷新并重试，原任务保留，成功的 v1 只需一次请求。未回答关键问题时确认被拦截。应用答复后发出一次返修请求和一次独立评审请求，v2 可确认。切换 v1 和 v2 分别显示自审意见和评审意见。新建的默认独立评审任务发出两次请求。测试共收到六次模拟请求，临时服务、脚本和浏览器配置已清理。

## 本地运行

执行 `.\start-review.cmd`，配置中转站或分析模型。在新建需求表单选择「单次自审」，提交后查看 v1 的「自审意见」。遇到需要澄清的关键问题时，保存并应用答复，可以从版本下拉框对照 v1 自审和 v2 独立评审。[需求评审台](http://127.0.0.1:3000/#/review)
