# AgentVerse Review 需求评审台

基于 [Peiiii/AgentVerse](https://github.com/Peiiii/AgentVerse) 二次开发的需求评审工作台。分析 Agent 把需求原文转为可验收的条目，评审 Agent 提出意见，用户澄清并确认后导出 Markdown。上游提供专家讨论、角色配置和模型调用基础，版权声明及 MIT 条款见 [LICENSE](LICENSE)。

## 二次开发内容

- **需求评审业务流程**。新增分析与评审分工、澄清答复、版本对比、验收记录和 Markdown 导出。[评审工作台](src/common/features/requirement-review/)
- **可恢复的后台任务**。本机 API 返回任务 ID，Node Worker 和 SQLite 支持幂等提交、初稿断点续跑、超时重试、手动停止及阶段用量查询。[任务 API 与存储](server/review-jobs/)
- **评测与故障验证**。用有参考标注的案例对比单次自审和独立评审，记录阻塞检出、误拦、耗时与 Token，并在 CI 执行 Worker 故障测试。[评测脚本](scripts/eval/) · [CI 工作流](.github/workflows/ci.yml)

## 无需 API Key 验证

使用 **Node.js 24** 和 **pnpm 11.25.0**，在项目根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm run test:review-jobs
```

验证命令会启动本机 API、Node Worker、临时 SQLite 和模拟 Responses 服务，覆盖重复提交、流式超时与重试、停止请求、重启续跑及旧库迁移。可以在测试输出里找到 `A new Worker resumes a saved draft`，对应面试演示的断点续跑场景。

[两份面试案例与证据](docs/interview/agent-review-cases.md) · [12 条留出案例的逐案结果](agentverse-review-eval-v0.53.0-holdout.json)

## 使用真实模型

在 Windows 的 PowerShell 中进入项目根目录，运行启动脚本。

    .\start-review.cmd

启动脚本使用 Node.js，缺少项目依赖时通过 `npm exec` 调用 pnpm 11.25.0 按锁文件安装。评审台已在运行时，脚本会显示现有地址。默认打开 [需求评审台](http://127.0.0.1:3000/#/review)。如果 3000 端口被其他程序占用，以终端显示的 Local 地址为准。

本机已有保存的中转配置时，启动脚本会从 `%LOCALAPPDATA%\AgentVerseReview\relay-config.json` 读取接口、模型与凭证文件位置，由当前 Windows 用户解密 DPAPI 凭证并在本机服务器转发请求。页面自动恢复模型配置，刷新后无需重新输入 Key；真实 Key 不会传给浏览器，也不会保存在仓库中。此模式可用于不允许浏览器跨域请求的中转站。凭证只能由保存它的 Windows 用户在原机器上解密。

要给所有 Agent 共用 GPT 6.1 Sol，在「统一中转站」选择 **Responses**，输入中转站的 Base URL 和 API Key，然后点「启用中转站」。Base URL 可填 `https://你的中转站/v1` 或中转站提供的完整 `/responses` 接口地址。模型预填 `gpt-6.1-sol`，请按中转站实际模型 ID 修改。启用后，评审、专家讨论、单聊和角色配置助手共用该模型。浏览器直接请求中转站，需要中转站允许当前页面的跨域请求。已有的 Chat Completions 中转站可以继续选择对应接口。

按角色用各自供应商时，在「角色与模型」选择模型并填相应的 Key。模型配置和当前任务版本保存在浏览器本地。API Key 在刷新后需要重新输入。

左侧“需求任务”列出已保存任务的标题、处理状态和版本数。点击“新建需求”会打开新表单并保留已有任务；开始评审后，新任务加入列表。点击任务可继续处理，页面会打开它的最新版本，原有答案、评审和确认记录保留。刷新后恢复上次选中的任务或新建界面。Agent 运行期间暂不能切换任务或新建需求。

任务保存在当前浏览器、当前站点地址的本地存储中；不同浏览器、地址或端口的数据互相独立。v0.4.0 首次读取时会迁移原有单任务，旧存储仍保留作为升级前备份。本轮未增加云同步。

在「需求任务」点击「导出备份」，即可下载所有已保存任务的 JSON 文件。到另一浏览器打开评审台，点击「导入备份」并选择该文件。原始需求、草稿版本、澄清答复、评审意见和确认记录都可恢复。编号相同的任务以目标浏览器中的记录为准。单份备份最大 5 MiB，模型连接配置与凭证单独管理。

草稿中的澄清问题带有 `Q` 编号和“关键问题 / 补充问题”标记。逐项填写并保存答复后，点击“应用答复并重新评审”，分析 Agent 会把用户决定写入新版本，再由评审 Agent 核对。问题状态依次为“待回答 → 已保存 · 待应用 → 已纳入草稿”。关键问题未回答、已保存答复尚未应用，或最新版本评审未成功时，均不能确认交付。导出的 Markdown 同时记录已确认事实和仍保留的补充问题。

首页是需求评审台。右上角的「专家讨论」进入上游功能。

本次改动和验证流程见 [v0.2.0 迭代记录](docs/logs/v0.2.0-requirement-review/README.md)。
真实中转站联调和本机凭证使用方式见 [v0.2.3 迭代记录](docs/logs/v0.2.3-local-relay/iteration-notes.md)。
需求澄清、旧任务迁移与本轮验证见 [v0.3.0 迭代记录](docs/logs/v0.3.0-requirement-clarifications/iteration-notes.md)。
多需求任务管理与单任务升级方式见 [v0.4.0 迭代记录](docs/logs/v0.4.0-review-task-workspace/iteration-notes.md)。
在“草稿版本”选择 v2 或更新版本，再点“对比版本”。页面默认对照上一版，也可从“对比基准”选择更早版本。已确认的 Markdown 包含每轮草稿变更记录。[v0.5.0 迭代记录](docs/logs/v0.5.0-review-version-comparison/iteration-notes.md)
任务备份与恢复的验证见 [v0.6.0 迭代记录](docs/logs/v0.6.0-review-workspace-backup/iteration-notes.md)。

在「需求任务」切换「未归档」和「已归档」，可按标题关键词查找。打开任务后可归档或恢复。归档期间可查看和对比历史版本，恢复后可以继续评审。JSON 备份会保留归档状态。[v0.7.0 迭代记录](docs/logs/v0.7.0-review-task-archive/iteration-notes.md)

确认需求后，在最新版本下方打开「验收清单」。按实际验证结果选择待验收、通过或未通过，填写可选备注并保存。Markdown 和 JSON 备份都会带上已保存的记录。[v0.8.0 迭代记录](docs/logs/v0.8.0-review-acceptance-checklist/iteration-notes.md)

复测后，更新条目的结果或备注并保存。展开该条目的「复测记录」可查看历次结果、备注和保存时间。验收统计按每个条目的最新结果计算，归档任务和导出文件仍可查阅历史。[v0.9.0 迭代记录](docs/logs/v0.9.0-review-acceptance-history/iteration-notes.md)

已确认的任务可在「验收清单」点击「生成验收用例」。验收用例 Agent 依据确认稿和已应用的答复，为每个需求生成一个场景、操作步骤和预期结果。手动执行后，可在原清单填写实际结果。用例可随 Markdown 导出，并通过 JSON 备份恢复。[v0.10.0 迭代记录](docs/logs/v0.10.0-acceptance-case-agent/iteration-notes.md)

当所有条目的已保存结果都为「通过」时，可在验收清单点击「确认验收完成」。任务显示完成时间，已保存的用例和结果转为只读。需要继续复测时，点击「撤回验收确认」即可编辑。Markdown 和 JSON 备份包含完成时间。[v0.11.0 迭代记录](docs/logs/v0.11.0-final-acceptance/iteration-notes.md)

在「验收清单」点击「仅看未通过」，可集中查看当前需要处理的条目。点击「导出问题清单」可下载 Markdown，交接需求编号、验收条件、已有用例和实际备注。复测保存为通过后，该条目会从问题清单移除。[v0.12.0 迭代记录](docs/logs/v0.12.0-acceptance-issues/iteration-notes.md)

在左侧「需求任务」选择「验收进度」，可按待验收、待修复、待复测、待确认验收和验收完成筛选。可以同时搜索标题和切换归档范围，任务状态随保存的验收结果更新。[任务筛选迭代记录](docs/logs/v0.13.0-acceptance-task-filter/iteration-notes.md)

左侧「需求任务」的「导出筛选问题清单」可将当前筛选范围内的未通过条目合并到一份 Markdown，按任务、确认版本和需求编号列出，方便一次交接多个任务。[v0.14.0 迭代记录](docs/logs/v0.14.0-workspace-acceptance-issues/iteration-notes.md)

验收未通过后，可在该条目保存「修复说明」。问题清单会带上说明供复测交接。保存新验收结果后，原说明随当次失败收进「复测记录」。[v0.15.0 迭代记录](docs/logs/v0.15.0-repair-notes/iteration-notes.md)

修复结束后，点击未通过项的「标记待复测」，系统会记录交接时间。任务有未交接的失败项时列为待修复，所有当前失败项都交接后列为待复测。保存复测结果后，可在「复测记录」查看该次交接时间。[v0.16.0 迭代记录](docs/logs/v0.16.0-retest-handoff/iteration-notes.md)

左侧「待复测队列」按交接时间列出未归档任务中的待复测条目。点击可打开对应任务的最新版本并定位到验收条目，也能处理处于待修复阶段的任务中已交接的条目。[v0.17.0 迭代记录](docs/logs/v0.17.0-retest-queue/iteration-notes.md)

在待复测条目点击「生成复测建议」，Agent 会根据该条目的验收条件、失败备注和修复说明给出操作步骤与预期结果。手动执行后再保存实际结果，建议会随本轮记录留档。[v0.18.0 迭代记录](docs/logs/v0.18.0-retest-advice/iteration-notes.md)

保存通过或失败的结果时，可附上一条截图、测试报告或工单链接。复测时填写本轮证据，原链接随原结果进入历史。[v0.19.0 迭代记录](docs/logs/v0.19.0-acceptance-evidence/iteration-notes.md)

全部验收项通过并确认完成后，可生成「验收交付摘要」。摘要概括已验收范围、已记录的结果和复测经过，可随已确认版本的 Markdown 或 JSON 备份保留。[v0.20.0 迭代记录](docs/logs/v0.20.0-acceptance-summary/iteration-notes.md)

在左侧「需求任务」按标题、归档状态和验收进度筛选后，点击「导出筛选交付简报」，可下载这些已完成任务的验收信息和已有摘要。[v0.21.0 迭代记录](docs/logs/v0.21.0-acceptance-brief/iteration-notes.md)

左侧「待修复队列」汇总未归档任务中尚未交接复测的失败条目。点击可定位到对应验收项，保存修复说明后可标记待复测。[v0.22.0 迭代记录](docs/logs/v0.22.0-repair-queue/iteration-notes.md)

打开待修复项，编辑修复说明后可点「保存说明并交接复测」，一次保存新版说明和交接时间，并把条目移入待复测队列。[v0.23.0 迭代记录](docs/logs/v0.23.0-repair-handoff/iteration-notes.md)

在待修复队列勾选已处理的条目，再点击「批量交接复测」，可一次交接不同任务中的多个验收项。[v0.24.0 迭代记录](docs/logs/v0.24.0-batch-retest-handoff/iteration-notes.md)

在待复测队列勾选尚未生成建议的条目，再点击「批量生成复测建议」。Agent 会逐条使用当前模型生成，成功的建议立即保存，失败的条目可直接重试。[v0.25.0 迭代记录](docs/logs/v0.25.0-batch-retest-advice/iteration-notes.md)

打开已生成建议的复测项，可以逐步勾选完成情况。进度自动保存，并随本轮复测进入历史。[v0.26.0 迭代记录](docs/logs/v0.26.0-retest-step-progress/iteration-notes.md)

待复测队列显示每条建议已完成的步数，可筛选待生成建议、步骤待完成和步骤已完成的条目。[v0.27.0 迭代记录](docs/logs/v0.27.0-retest-queue-progress/iteration-notes.md)

在待复测队列选择进度筛选，再点「导出筛选复测单」，可下载对应条目的验收条件、修复说明、建议和步骤进度。[v0.28.0 迭代记录](docs/logs/v0.28.0-retest-execution-sheet/iteration-notes.md)

填写复测结果时，可先点「保存复测草稿」，切换任务或刷新后继续填写。确认结果后，点「保存复测结果」正式记录。[v0.29.0 迭代记录](docs/logs/v0.29.0-retest-result-draft/iteration-notes.md)

在「待复测队列」筛选「已有复测草稿」，核对并勾选相应条目，可批量保存这些复测结果。[v0.30.0 迭代记录](docs/logs/v0.30.0-batch-retest-results/iteration-notes.md)

在未归档的需求任务中筛选「待确认验收」，勾选已核对的任务后可批量确认验收完成。[v0.31.0 迭代记录](docs/logs/v0.31.0-batch-acceptance-completion/iteration-notes.md)

在未归档的需求任务中筛选「验收完成」，勾选还没有摘要的任务，可批量生成并保存验收交付摘要。[v0.32.0 迭代记录](docs/logs/v0.32.0-batch-acceptance-summary/iteration-notes.md)

在「需求任务」点击「预览筛选交付简报」，可核对当前筛选范围内已完成验收的任务及摘要，再下载预览中的 Markdown。[v0.33.0 迭代记录](docs/logs/v0.33.0-acceptance-brief-preview/iteration-notes.md)

在交付简报预览中，可以按任务调整本次交付范围。下载的 Markdown 只包含勾选项，直接导出仍覆盖当前筛选范围。[v0.34.0 迭代记录](docs/logs/v0.34.0-select-acceptance-brief-tasks/iteration-notes.md)

在交付简报预览中点击「复制 Markdown」，可将当前勾选任务的简报粘贴到消息或文档中。[v0.35.0 迭代记录](docs/logs/v0.35.0-copy-acceptance-brief/iteration-notes.md)

在交付简报预览中勾选「附上验收证据链接」，可随当前选中的任务分享其通过记录里的证据链接。[v0.36.0 迭代记录](docs/logs/v0.36.0-acceptance-brief-evidence/iteration-notes.md)

在「验收进度」选择「验收完成 · 待生成摘要」查找待补摘要的任务，或选择「验收完成 · 已有摘要」整理可交付的简报。[v0.37.0 迭代记录](docs/logs/v0.37.0-acceptance-summary-filter/iteration-notes.md)

批量确认验收或批量生成摘要时，可使用「全选当前筛选」勾选当前范围内所有可处理任务，也可一键「清空选择」。[v0.38.0 迭代记录](docs/logs/v0.38.0-select-all-acceptance-batch/iteration-notes.md)

批量生成摘要后，点击「预览本批交付简报」，可直接查看并下载本次成功保存的摘要。[v0.39.0 迭代记录](docs/logs/v0.39.0-preview-acceptance-summary-batch/iteration-notes.md)

批量生成摘要期间，可点击「完成当前项后停止」。已经开始的请求会处理完，尚未开始的可见任务保留勾选，便于继续生成。[v0.40.0 迭代记录](docs/logs/v0.40.0-stop-acceptance-summary-batch/iteration-notes.md)

批量生成摘要时，展开「查看本批任务结果」，可以按提交顺序核对每项的生成状态、已保存结果和未开始任务。[v0.41.0 迭代记录](docs/logs/v0.41.0-acceptance-summary-batch-details/iteration-notes.md)

在本批任务结果中点击「重试本批失败项」，可重新生成当前筛选范围内仍可处理的失败任务。[v0.42.0 迭代记录](docs/logs/v0.42.0-retry-failed-acceptance-summaries/iteration-notes.md)

停止批量生成后，点击「继续本批未开始项」，可以处理当前筛选内的未开始任务，并把结果追加到原批次的明细与简报。[v0.43.0 迭代记录](docs/logs/v0.43.0-continue-acceptance-summary-batch/iteration-notes.md)

重试本批失败项也会更新原批次。已保存的摘要继续纳入本批简报，未开始的任务可在同一份明细中继续生成。[v0.44.0 迭代记录](docs/logs/v0.44.0-retry-in-acceptance-summary-batch/iteration-notes.md)

停止或完成批量生成后，可展开本批结果并下载 Markdown 任务明细，用于交接已保存、失败、跳过和未开始的任务。[v0.45.0 迭代记录](docs/logs/v0.45.0-download-acceptance-summary-batch-report/iteration-notes.md)

在本批结果中使用「本批任务状态」可以快速查看某一类任务，下载明细仍包含整批。[v0.46.0 迭代记录](docs/logs/v0.46.0-filter-acceptance-summary-batch-results/iteration-notes.md)

批次停止或完成后，在同一个浏览器标签页刷新，回到摘要筛选即可恢复明细并按需继续处理。[v0.47.0 迭代记录](docs/logs/v0.47.0-restore-acceptance-summary-batch/iteration-notes.md)

刷新或切换任务筛选后，可以在需求任务区直接查看最近摘要批次。需要处理失败或未开始项时，可从明细前往待生成摘要。[v0.48.0 迭代记录](docs/logs/v0.48.0-view-acceptance-batch-across-filters/iteration-notes.md)

在本批任务明细点击任务标题，即可打开对应需求详情，当前任务筛选会保留。[v0.49.0 迭代记录](docs/logs/v0.49.0-open-task-from-acceptance-batch/iteration-notes.md)

从明细打开任务后，点击「返回本批任务结果」即可回到原任务行，继续核对同批结果。[v0.50.0 迭代记录](docs/logs/v0.50.0-return-to-acceptance-batch/iteration-notes.md)

对照评测可使用同一 Responses 中转站和模型，对比单次起草自审与分析后独立评审。运行 `npm run eval:review -- --help` 查看参数。[v0.51.0 评测方法和复现步骤](docs/logs/v0.51.0-requirement-review-benchmark/iteration-notes.md)

分析、评审和返修按本期交付范围区分阻塞与补充项。阻塞判断需对应具体的业务结果、强制约束或可验收行为。[v0.52.0 校准与复测记录](docs/logs/v0.52.0-calibrate-review-blocking/iteration-notes.md)

在 `eval:review` 加上 `--suite holdout`，可评测六组成对的新场景。每组同时正确拦截和放行才计为通过。[v0.53.0 成对评测方法与结果](docs/logs/v0.53.0-holdout-review-benchmark/iteration-notes.md)

新建需求时可在「首轮评审方式」选择「单次自审」，由分析模型一次生成初稿和自审意见。默认使用「独立评审」，应用澄清答复或返修后的新版本交给独立评审角色。[v0.54.0 首轮评审方式](docs/logs/v0.54.0-first-pass-self-review/iteration-notes.md)

使用本机保存的 Responses 中转启动时，首轮评审由独立 Worker 执行，任务和结果保存在本机 SQLite。可在当前需求查看后端任务 ID，刷新后继续查询进度。[v0.55.0 后端任务与查询接口](docs/logs/v0.55.0-persistent-review-jobs/iteration-notes.md)

后台首轮评审支持按步骤恢复。草稿已写入 SQLite 后，Worker 重新领取任务时从评审继续。重复请求沿用同一个幂等键，评审失败可在原任务里重试。[v0.56.0 恢复、重试与幂等提交](docs/logs/v0.56.0-durable-review-recovery/iteration-notes.md)

后台任务可以查看各阶段每次执行的耗时、输入和输出 Token，以及失败或中断信息。用 `npm run test:review-jobs` 复现并发重复提交、模型超时和 Worker 重启恢复。[v0.57.0 执行记录与故障测试](docs/logs/v0.57.0-review-attempts-and-fault-tests/iteration-notes.md)

GitHub Actions 在 PR 和主分支推送时运行锁文件安装、ESLint、构建、Jest 和后台故障回归。故障回归使用本机模拟中转，不需要模型凭证。[v0.58.0 自动化验证](docs/logs/v0.58.0-ci-verification/iteration-notes.md)

后台任务排队或运行时可点击「停止后台评审」。停止状态会保留，仍可查看原任务的执行记录。需要重新评审时可新建任务。[v0.59.0 停止后台评审](docs/logs/v0.59.0-cancel-review-jobs/iteration-notes.md)

---


## AgentVerse - AI 专家团队协作平台

让多个 AI 专家一起为你解决问题的协作平台

[English](./README_EN.md) | 简体中文

## 🔍 这是什么？

AgentVerse 是一个支持多 AI 智能体协作对话的开源平台。在这里，多个具有不同专业领域和个性的 AI 专家可以自主交流、协作讨论，为你提供多角度的专业见解和解决方案。

## 🚀 在线体验

直接体验：[AgentVerse 演示](https://agent.dimstack.com)

![演示截图](./screenshots/demo2.jpeg)

### 📸 更多截图

![首页概览](./screenshots/agent-verse-first-page.png)
![群聊讨论](./screenshots/agnet-verse-gangjing-discussion.png)
![头脑风暴与笔记](./screenshots/agentverse-brainstorming-with-note.png)
![Agent 共创编辑](./screenshots/agent-verse-edit-with-agent.png)

**核心特点：**
- 💬 **多专家协作对话** - 不是简单的聊天机器人，而是一个能自主思考、协作的 AI 专家团队
- 🧠 **丰富的角色设定** - 每个 AI 都有自己的专业领域、个性和思维风格
- 🔄 **自主对话管理** - AI 之间会自动交流讨论，无需你手动协调
- 🛠️ **强大的工具系统** - 支持 MCP 协议，AI 可以使用各种工具完成任务
- 📁 **文件管理能力** - 内置文件系统，支持文件操作和管理

## 🌟 核心功能

### 1️⃣ 丰富的预设专家团队

针对不同场景，我们提供了 **14 个预设专家团队**：

**思维探索类：**
- **思维探索团队** - 深度思考和创新（推荐）
- **自由思考组** - 开放性思考和深度探讨
- **认知融合团队** - 概念转化和模式识别
- **情绪决策团队** - 情绪智能和决策优化
- **结构化思考团队** - 使用结构化框架解决问题
- **超级思维团队** - 全方位思维专家团队

**创作类：**
- **小说创作组** - 故事创作和剧情发展
- **创意激发组** - 创意发散和跨界思维
- **叙事探索团队** - 故事结构和多元可能性

**商业类：**
- **创业创新组** - 商业模式和市场分析
- **产品开发组** - 产品设计、开发和项目管理
- **实践执行团队** - 实际执行和项目落地

**其他：**
- **时间探索团队** - 时间视角和历史灵感
- **Agent设计组** - AI Agent 系统设计

### 2️⃣ 自定义 Agent 创建

- **对话式创建** - 通过自然语言对话创建专属 AI 智能体
- **智能配置助手** - AI 助手帮你完善 Agent 配置，减少手动操作
- **灵活定制** - 支持自定义角色、性格、专长、行为方式等

### 3️⃣ MCP 工具集成

支持 **Model Context Protocol (MCP)**，让 AI 可以使用外部工具：
- 文件系统操作
- 数据查询和分析
- 信息检索
- 自动化任务
- 代码生成和执行

### 4️⃣ 文件管理系统

内置基于 LightningFS 的文件系统：
- 文件/目录的增删改查
- 文件内容编辑和预览
- 文件搜索
- 文件上传和下载

### 5️⃣ 多讨论管理

- 支持多个独立的讨论话题
- 讨论状态控制（活跃/暂停）
- 消息历史记录
- 自动标题生成

## 💡 应用场景

### 头脑风暴和创意激发
让不同思维方式的 AI 专家一起激发创意，从多角度思考问题。

### 产品设计与评估
产品经理、开发者、设计师和用户体验专家一起讨论产品方案。

### 决策辅助
获取多个专业角度的分析和建议，辅助重要决策。

### 学习辅导
多位导师从不同角度解释概念，提供全面的学习支持。

### 代码开发与调试
AI 专家协作分析代码问题，提供解决方案，并可以使用工具执行实际操作。

## 🛠️ 技术特点

- 🌐 **完整的智能体生态** - 多角色协作、自主对话、场景化应用
- 📱 **响应式设计** - 完美支持桌面端和移动端
- 🎨 **深色/浅色主题** - 支持主题切换
- 🔌 **可扩展架构** - 支持插件和扩展
- 🛡️ **类型安全** - 完整的 TypeScript 支持

## 🚀 快速开始

### 环境要求
- Node.js >= 18
- pnpm >= 8.0

### 安装步骤

1. **克隆并安装**
```bash
git clone https://github.com/Peiiii/AgentVerse.git
cd AgentVerse
pnpm install
```

2. **配置环境变量**
```bash
cp .env.example .env
# 编辑 .env 文件，配置 AI 服务商和 API Key
```

3. **启动开发服务器**
```bash
pnpm dev
```

访问 `http://localhost:3000` 即可使用。

## 🗺️ 开发计划

近期：
- [x] 主题切换（亮暗主题）
- [x] 移动端适配
- [x] 添加自动终止机制
- [x] 支持自定义大模型 API_KEY
- [x] MCP 工具集成
- [x] 文件管理系统
- [x] 多语言支持（中文/英文）

## 📄 许可证

本项目采用 MIT 许可证 - 查看 [LICENSE](LICENSE) 文件了解详情

## 📞 联系我们

- [GitHub Issues](https://github.com/Peiiii/AgentVerse/issues)
