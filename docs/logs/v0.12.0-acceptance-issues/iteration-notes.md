# 验收问题清单 v0.12.0

已确认任务可在「验收清单」切换「仅看未通过」。筛选依据每条需求最新保存的结果。复测保存为通过后，该条目会从筛选视图移除。切回全部条目时，可以继续编辑尚未保存的内容。

「导出问题清单」按当前确认版本生成 Markdown，包含未通过条目的需求编号、验收条件、已有用例、实际备注和保存时间。旧版任务也可以导出。归档任务支持查看和下载，保存的未通过条目处理完后，导出按钮会禁用。

## 阅读代码

- [验收清单](../../../src/common/features/requirement-review/components/review-acceptance-checklist.tsx) 切换条目可见性，保留表单编辑状态。
- [需求评审状态](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts) 将当前任务交给导出服务。
- [Markdown 导出](../../../src/common/features/requirement-review/services/review-document.ts) 将已保存的失败结果、对应需求与已有用例整理成问题清单。

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

构建和 TypeScript 检查通过。11 个 Jest 测试套件共 136 项通过。Lint 为 0 个错误、70 条既有警告。

隔离 Chrome 导入一份包含未通过、通过及待验收结果的确认任务。验证筛选保留未保存的表单内容。下载的 Markdown 只包含当前未通过项的验收条件、用例、预期结果与已保存的多行备注，通过项的历史失败记录不会进入清单。归档后仍可下载。恢复任务并将最后一项未通过保存为通过后，筛选显示空状态，导出按钮禁用。刷新后恢复查看全部条目。

## 本地运行

运行 `.\start-review.cmd`，打开已确认需求的最新版本，从「验收清单」查看和导出当前未通过条目。[需求评审台](http://127.0.0.1:3000/#/review)
