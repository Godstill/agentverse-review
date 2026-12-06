# 批量保存复测结果 v0.30.0

展开「待复测队列」，在「复测进度筛选」选择「已有复测草稿」。列表会显示每份草稿的结果状态。可点击条目核对备注和证据，再勾选准备提交的条目，点击「批量保存复测结果」。同一个需求编号可以按所属任务分别选择。

批量保存复用单条确认规则。通过项进入已通过状态，再次未通过的条目回到待修复队列，待验收草稿提交后回到待验收状态。保存的草稿转为当前结果，原失败、修复说明、证据和步骤进度进入历史。

写入前会核对所有条目的最新交接记录和草稿。如果任一条目已变更，整批保留原状，并提示重新勾选。写入失败时，可保留当前选择重试。

## 阅读代码

1. 看草稿筛选怎样显示保存状态，切换批量操作。[验收队列组件](../../../src/common/features/requirement-review/components/review-acceptance-queue.tsx)
2. 看工作台怎样核对批量选择，并写入当前工作区。[工作台 Hook](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts)
3. 对照批量处理和单项保存怎样共用失败记录、草稿和历史更新。[工作区服务](../../../src/common/features/requirement-review/services/review-workspace.ts) · [验收服务](../../../src/common/features/requirement-review/services/review-acceptance.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过，16 个测试套件的 250 项测试通过。全量 ESLint 无错误，Hook 依赖警告为 0，其余警告 58 条。构建仍会提示 CSS 压缩和产物体积警告。

用 `node.exe node_modules/vite/bin/vite.js preview --port 31997 --host 127.0.0.1 --strictPort` 预览生产构建，在临时 Chrome 配置中导入了五条演练任务。验证了同编号跨任务选择、已有草稿筛选、冲突时整批零写入、通过和未通过草稿一次保存、历史与证据保留、未选条目以及刷新恢复。预览和临时文件已清理。

## 本地运行

运行 `.\start-review.cmd`，在需求评审台的「待复测队列」里筛选已有草稿。[需求评审台](http://127.0.0.1:3000/#/review)
