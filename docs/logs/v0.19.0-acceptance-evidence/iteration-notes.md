# 验收证据链接 v0.19.0

验收或复测时，选择「通过」或「未通过」，可填写一条证据链接后保存。证据可以指向团队已有的截图、测试报告或工单。链接支持完整的 HTTP 和 HTTPS 地址，访问权限由资料所在的服务管理。

标记待复测后，新一轮的证据输入框会留空，当前失败记录仍显示原链接。保存复测结果后，可展开「复测记录」查看原结果和证据。任务完成或归档后仍可查看链接。

单任务和跨任务问题清单包含当前失败项的证据。已确认版本的 Markdown 和 JSON 备份保留当前及历史链接，已有的 v1 备份仍可导入。

## 阅读代码

1. 看界面怎样区分已保存的证据和复测表单里的输入。[验收清单](../../../src/common/features/requirement-review/components/review-acceptance-checklist.tsx)
2. 看保存时怎样校验地址、核对验收条目、把上一轮结果和证据写入历史。[验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts)
3. 看同一个可选字段怎样写入不同文件格式。[Markdown 导出](../../../src/common/features/requirement-review/services/review-document.ts) · [JSON 备份](../../../src/common/features/requirement-review/services/review-backup.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过，11 个测试套件的 178 项测试通过。Lint 无错误，保留 70 条已有警告。构建仍会提示 CSS 压缩和产物体积警告。

用 `npm.cmd run preview -- --port 31984 --host 127.0.0.1 --strictPort` 预览生产构建，在临时目录用 Chrome 导入旧版备份演练。验证了非法地址被拒绝、复测表单留空、旧链接随原结果留档、确认和归档后仍能查看、单任务与跨任务问题清单及确认版 Markdown 导出、干净浏览器的 JSON 恢复。针对已保存证据链接的条目，回归测试核对了复测建议 Agent 发给模型的固定字段。

## 本地运行

运行 `.\start-review.cmd`，打开已确认任务的验收清单。[需求评审台](http://127.0.0.1:3000/#/review)
