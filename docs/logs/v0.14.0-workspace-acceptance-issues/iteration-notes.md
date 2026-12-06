# 跨任务问题清单 v0.14.0

在左侧「需求任务」按标题、归档范围或验收进度选择任务范围，点击「导出筛选问题清单」即可下载一份 Markdown。每个任务按标题和编号分组，列出确认版本、当前未通过的需求、已保存的实际结果和已有参考用例。

按钮在当前列表有未通过项时可用。复测状态保存后，导出范围和问题内容随之更新。任务编号和需求编号可一起用于定位记录。

## 阅读代码

- [评审状态](../../../src/common/features/requirement-review/hooks/use-requirement-review.ts) 将同一份任务筛选结果用于列表和批量导出。
- [Markdown 导出](../../../src/common/features/requirement-review/services/review-document.ts) 按任务组织当前未通过项，并与单任务问题清单共用记录格式。
- [任务列表](../../../src/common/features/requirement-review/components/review-task-list.tsx) 提供批量导出入口。

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

构建和 TypeScript 检查通过。11 个 Jest 测试套件共 143 项通过。Lint 为 0 个错误、70 条既有警告。

隔离 Chrome 导入演练任务，验证两个均有 R1 的任务可在同一份 Markdown 中独立呈现，验收条件、用例和备注与所属任务一致。验证标题与验收进度组合时的导出范围，切换归档后下载相应报告，将当前范围最后一项未通过保存为通过后按钮即时禁用。单任务报告也通过实测。

## 本地运行

运行 `.\start-review.cmd`，在左侧「需求任务」筛选交接范围，再点击「导出筛选问题清单」。[需求评审台](http://127.0.0.1:3000/#/review)
