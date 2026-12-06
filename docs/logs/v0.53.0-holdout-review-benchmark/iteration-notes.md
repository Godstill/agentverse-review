# 新场景成对评测 v0.53.0

上一轮用原案例检查了阻塞判定校准。这一轮预先编写 12 个新的合成案例，按六个场景配对。每组使用相同的业务背景，一条存在会影响本期验收的冲突、关键缺失或不可判定的硬性指标，另一条给出足以验收的规则。评测使用 v0.52.0 的模型提示词和现有确认规则。人工复核可逐案对照预设标注与模型生成的澄清问题、评审意见。

## 复现

在项目根目录运行 `.\start-review.cmd`，保持本机 Responses 中转运行。在另一窗口运行以下命令，端口及模型 ID 按本机配置调整。

```powershell
$report = Join-Path $env:TEMP ('review-holdout-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.json')
npm.cmd run eval:review -- --suite holdout --relay http://127.0.0.1:3000 --model gpt-6.1-sol --out $report
```

全量成功时共 36 次模型请求。默认套件 `regression` 对应 v0.51.0 的 18 个案例。可以加 `--case H01` 只检查一条新案例，模型调用和 JSON 输出方式与原命令相同。

## 读报告

- `dataset.suite` 标明运行的案例集。`dataset.pairedCases` 统计两种流程都成功的单条案例，保留单条的检出率和误拦率。
- `scenarioPairs.totalPairs` 统计选中案例涉及的场景组。只有组内两条案例都执行且两种流程一共四次判定都有效，该组才进入 `comparedPairs`。一种流程需要拦下应拦截案例并放行合格案例，才计为通过该组。
- 某条案例请求失败时，同组另一条案例仍可单独计入案例级指标。只运行一条案例时，组级分母为零，正确率为 `null`。模型请求仅包含评审所需的需求文本和草稿。场景组编号与参考标注保留在报告内，供人工核对。

## 真实模型结果

使用同一 `gpt-6.1-sol` Responses 中转，运行提前冻结的 12 条新案例。36 次模型调用均完成，六组都进入成对比较。逐条对照了六条应拦截案例的参考标注，两种流程的澄清问题或评审意见都指出了标注中的阻塞原因。

| 指标 | 单次起草自审 | 分析后独立评审 |
|---|---:|---:|
| 应拦截案例检出 | 6/6 | 6/6 |
| 合格案例误拦 | 0/6 | 0/6 |
| 两条都判对的场景组 | 6/6 | 6/6 |
| 模型请求数 | 12 | 24 |
| 总 Token | 16,983 | 25,524 |
| 平均每案例耗时 | 20.51 秒 | 19.93 秒 |

以展览提醒为例，使用中文页面完成预约后，用户可以把账号语言改为英文。缺少语言来源规则的版本在两条流程中均被拦截，明确按预约时语言发送的版本均被放行。

结果来自一次新合成样本运行，记录的是两条完整流程的表现与用量。完整逐案输出保存在仓库外的桌面文件 `agentverse-review-eval-v0.53.0-holdout.json`。

## 阅读代码

1. 对照每组 `pairId` 的两条需求，找出决定是否阻塞的条件。[新场景案例集](../../../scripts/eval/requirement-review-holdout-cases.json)
2. 查看命令如何选择内置案例集，并写入 `dataset.suite`。[命令入口](../../../scripts/eval/requirement-review.mjs)
3. 阅读 `summarizeScenarioPairs` 的分母和两条都判对的规则，对照请求失败的回归测试。[评测逻辑](../../../src/common/features/requirement-review/services/review-benchmark.ts) · [回归测试](../../../src/common/features/requirement-review/services/__tests__/review-benchmark.test.ts)

## 验证

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
```

生产构建和 TypeScript 检查通过。19 个测试套件、286 项测试全部通过。ESLint 有 0 个错误、58 条已有警告，Hook 依赖警告 0 条。

在仓库外用实际 CLI 对本机模拟 Responses 服务发出 77 次请求。全量留出集产生 12 条有效案例和 6 个有效场景对。注入一条 HTTP 502 后，单案例口径保留 11 条，场景口径保留 5 对。验证了默认回归集、单条案例的组级分母为零、错误参数被拒绝以及标注和场景编号未发给模型。模拟服务和临时文件已清理。
