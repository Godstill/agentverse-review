# 继续本批未开始项 v0.43.0

停止批量生成后，展开「查看本批任务结果」，点击「继续本批未开始项」。按钮数量跟随当前筛选，即使任务已经取消勾选，也可以从这个入口继续。可以先用标题缩小范围处理一部分，再清除筛选继续其余任务。

续跑更新原批次的进度和明细。新保存的摘要会并入本批简报，先前失败项保留原状态，仍可从失败项入口重试。配置缺失时会提示检查模型配置，原批次仍可查看。批次进度在当前页面会话内保留，已生成摘要随任务保存。

## 阅读代码

1. 看工作台如何用本批明细和当前可见任务决定续跑范围，并从逐项状态汇总原批次进度。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
2. 查看从明细区触发续跑和显示当前筛选数量的方式。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx)
3. 对照页面测试中的范围收窄、凭据缺失和累计简报场景。[页面测试](../../../src/common/features/requirement-review/components/__tests__/requirement-review-page.test.tsx)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。17 个测试套件、272 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32020 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中以模拟 Responses 验证四项任务。停止后按标题分两次续跑，确认隐藏项不被提交、缺少配置时原批次可查看、请求仅覆盖本次可见未开始项。原行顺序和旧失败状态保留，简报累计三项成功摘要，下载与预览逐字节相同。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，开始批量生成摘要，停止后打开明细继续未开始项。[需求评审台](http://127.0.0.1:3000/#/review)
