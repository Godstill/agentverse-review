# 原批次失败重试 v0.44.0

展开「查看本批任务结果」，点击「重试本批失败项」。系统按原批次顺序重试当前筛选范围内仍可生成的失败任务，结果直接更新原来的任务行。之前成功保存的摘要继续留在本批简报里。未开始的任务也保留在这份明细中，可随后点击「继续本批未开始项」。

重试再次失败时，相应任务仍显示「生成失败」。缺少模型配置时可继续查看原批次。需要另起一批时，通过「批量生成验收交付摘要」提交当前勾选。

## 阅读代码

1. 查看新批次、原批重试与续跑如何调用同一套批量执行逻辑。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
2. 查看工作台如何从原批次任务状态汇总进度，并把成功结果交给简报预览。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx) · [文档服务](../../../src/common/features/requirement-review/services/review-document.ts)
3. 对照页面测试的一次停止、一次重试和一次续跑，检查每一步的任务范围和计数。[页面测试](../../../src/common/features/requirement-review/components/__tests__/requirement-review-page.test.tsx)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。17 个测试套件、273 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32022 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中模拟三项任务。标题筛选限制了可重试项，配置缺失时原批次保留且没有发出请求。恢复配置后仅重试失败项，随后继续未开始项。原顺序、验收记录和证据链接保留，简报从两项成功结果累计到三项，两次下载都与预览逐字节一致。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在批量摘要生成结果区使用「重试本批失败项」。[需求评审台](http://127.0.0.1:3000/#/review)
