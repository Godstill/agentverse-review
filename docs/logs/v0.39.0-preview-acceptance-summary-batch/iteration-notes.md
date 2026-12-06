# 预览本批交付简报 v0.39.0

批量生成验收交付摘要完成后，点击进度旁的「预览本批交付简报」。即使成功项已从待生成列表移出，也能从这里直接核对本次保存的摘要、复制或下载 Markdown，并按需附上证据链接。

本批简报只收录本次成功保存且仍与当前验收记录相符的任务。标题搜索可以继续用于定位失败项。重新提交后，预览对应新一次批量操作。本批入口只在当前页面会话保留，摘要随任务保存。要汇总多批结果，可切换到「验收完成 · 已有摘要」，再使用筛选交付简报。

## 阅读代码

1. 看批量生成如何记录成功保存的任务与摘要，打开预览前怎样核对任务状态。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
2. 看任务列表如何把本批结果交给同一个简报预览组件。[任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx) · [预览组件](../../../src/common/features/requirement-review/components/review-acceptance-brief-preview.tsx)
3. 查看文档服务如何从预览任务生成 Markdown。[文档服务](../../../src/common/features/requirement-review/services/review-document.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。17 个测试套件、268 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，其中 Hook 依赖警告 0 条。

用 `node.exe node_modules/vite/bin/vite.js preview --port 32012 --host 127.0.0.1 --strictPort` 预览生产构建，在隔离的 Chrome 中导入六条虚构任务。模拟 Responses 验证了部分成功后本批简报只含成功项，标题搜索范围变化后仍可打开。重试只请求失败项，新批简报只收录该项。下载文件与对应预览逐字节一致，证据链接随该批任务范围变化，撤回验收后本批入口消失。预览实例已停止，临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求任务中批量生成验收交付摘要，再打开本批交付简报。[需求评审台](http://127.0.0.1:3000/#/review)
