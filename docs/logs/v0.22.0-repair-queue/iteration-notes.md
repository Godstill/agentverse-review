# 跨任务待修复队列 v0.22.0

展开左侧「待修复队列」，可查看所有未归档任务中尚未交接复测的当前失败条目。队列按失败记录时间从早到晚排列，缺少时间的旧记录显示在末尾。点击条目会打开任务的最新版本并定位到对应验收项。标题搜索和验收进度筛选仍可用于左侧任务列表，队列汇总整个未归档范围。

保存修复说明后，点击「标记待复测」即可把条目交给复测。撤回交接或保存一条新的复测失败结果后，条目会回到待修复队列。归档期间暂停处理该任务，恢复后按当前记录重新进入队列。

## 阅读代码

1. 看当前失败记录如何按交接状态分配给两个队列，并从旧记录中读取可用时间。[工作区服务](../../../src/common/features/requirement-review/services/review-workspace.ts)
2. 看待修复和待复测怎样共用行组件与任务定位逻辑。[验收队列组件](../../../src/common/features/requirement-review/components/review-acceptance-queue.tsx) · [需求评审页](../../../src/common/features/requirement-review/components/requirement-review-page.tsx)
3. 对照保存修复说明、交接和保存新验收结果时的状态变化。[验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

构建和 TypeScript 检查通过，12 个测试套件的 201 项测试通过。Lint 无错误，保留 70 条已有警告。构建仍会提示 CSS 压缩和产物体积警告。

用 `node.exe node_modules/vite/bin/vite.js preview --port 31987 --host 127.0.0.1 --strictPort` 预览生产构建。在临时目录用 Chrome 导入演练任务，验证了日期排序、筛选独立性、从旧版本定位最新验收项、修复说明保存、交接和撤回、归档和恢复、复测再次失败后回到待修复，以及刷新后的队列。临时文件已清理，预览服务已停止。

## 本地运行

运行 `.\start-review.cmd`，打开有未交接失败项的工作区并展开「待修复队列」。[需求评审台](http://127.0.0.1:3000/#/review)
