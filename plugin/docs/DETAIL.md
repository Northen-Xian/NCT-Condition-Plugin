# 临床试验查阅

只认 **NCT 号**。单条支持 **模型** / **智能体** 两个引擎；批量支持 **纯模型** / **自动化** 两档。

## 打开

- 会话标题栏的 **「查阅」** 按钮；
- 或右侧栏 **+** → **临床试验查阅**。

## 单条

1. 输入 NCT 号，例如 `NCT04769414`。
2. 选引擎：
   - **模型** → 调本地 v2 模型，面板显示类别、置信度、top3；若「体系外概率」超过阈值，
     会额外标出 **未分类（可能不属于 24 类）**，并提示建议人工判断；
   - **智能体** → 发到专用的**后台会话**「临床试验查阅（后台）」，当前对话不出现任何消息；结果去那个会话看（首次自动创建，之后复用）。
3. **查阅** 执行，**打开页面** 直接开 `clinicaltrials.gov/study/NCT…`。
4. 输入 NCT 时面板会先显示官方登记：标题、条件、MeSH、摘要、登记版本日期。

Enter 等同「查阅」（按当前引擎）。

## 批量

1. 点 **选择名单 CSV**，选一个带 `Nct` 列的文件，例如
   `examples/sample_batch.csv`。有这些列更好：`brief_title`、`conditions`、
   `Interventions_treatment`、`primary_outcomes_clean`。
2. 选 **批量方式**（只有两档）：
   - **纯模型**：一次加载模型判完整张表，按下面的四档规则自动路由；
   - **自动化**：先跑模型，再把 `未分类 / 待复核 / 抽检` 三档交给**多个 subagent 并行判**，
     每条返回「判断 + 研究重点 + 依据 + 存疑」。
3. **全自动四档路由**（模型引擎）：
   - `other` 未分类：模型认为这条可能不属于 24 类疾病体系（器械/操作/行为/健康人研究等），
     一共 4,135 条医生判为 `OTHER` 的样本里能认出约 7 成，正常试验误报约 6%；
   - `review` 待复核：置信度 `< 0.8`。自动化里交给 subagent，纯模型里只打标记；测试集上约 8.6%；
   - `audit` 抽检：高置信度里按稳定哈希抽 4%，用来**估计**"自信地错"的比例；
   - `auto` 自动：其余直接采纳。测试集上约 87.7%，错率 3.3%。
   抽检是估计用途，不是抓错：4% 抽样只能把自动档错率估到 ±1.6pp（95% CI），
   抓不到其余约 96% 的高置信错误。同一份名单每次抽到同一批，便于复现。
4. **导出**：
   - 纯模型 → 一张 `ct_lookup_model_*.csv`；
   - 自动化 → 两张：`ct_lookup_model_*.csv`（模型结果）和 `ct_lookup_agent_*.csv`
     （智能体结果，含 `agent_focus / agent_reasoning / agent_evidence / agent_doubt`）。
5. 表格只显示前 200 行，导出是全部。
6. **批量不做人工复核**：面板里没有复核/改判入口，人只负责导出最终结果。
   想看过程可以去后台看会话（单条「让智能体看」也会建后台会话）。

## 自动化（批量）

点 **开始（自动化）** 后：

1. 模型先把整张表判完（没跑过就先跑）；
2. 只把需要复核的三档（`未分类` / `待复核` / `抽检`）发给 Host；
3. Host 每条试验从 ClinicalTrials.gov 取官方登记，按 15 条分批，
   用 `ctx.subagents.startActivation({ provider: 'spawn' })` **并行**起 subagent（最多 4 个同时）；
4. 每个 subagent 通过 `outputSchema` 返回结构化结果：
   `label / focus（研究重点）/ reasoning（判断思路）/ evidence（2–3 条依据）/ doubt（存疑）/ confidence`；
5. 面板里逐条显示「模型 → 智能体（不一致标 *）· 研究重点 · 判断思路 · 依据」。

**依据的要求**：`reasoning` 2–3 句（60–120 字）说明「研究重点 → 为什么落这一类 / 为什么归 OTHER」；
`evidence` 必须引用登记信息里的具体字段（条件/MeSH/干预/结局/摘要），每条 ≤40 字、2–3 条；
判 `OTHER` 时必须写清缺什么信息或为什么不属于。不许一句话空泛，也不许长篇大论。

推理强度固定 `low`；**不指定模型**，跟随 DSH 默认的子智能体路由（在 DSH 里更新模型即可生效）。
单批失败会记录在返回的 `errors` 里，不影响其他批次。

> **异步任务 + 轮询**：`POST /ct-lookup/agent-batch` 只负责创建后台任务并立刻返回 `jobId`
> （不再一个长请求等 10 分钟）；面板每 2 秒 `GET /ct-lookup/agent-job?id=` 查进度，
> 显示 `智能体判断中… N/M · 批次 x/y`。这样不会撞上 Node 的 `requestTimeout=300s`
> （超时会被浏览器报成 `Failed to fetch`）。

> 环境自检：面板启动时调 `GET /ct-lookup/agent-status`；如果当前 DSH 没有 `subagents` 服务
> 或 `spawn` provider，会禁用「自动化」并提示，只能跑「纯模型」。
>
> 因此「自动化」需要较新的 DSH（带 `subagents` 服务与 `spawn` provider）。
> 「纯模型」不依赖这些，任何能跑插件的 DSH 都可以。

## 智能体判断口径（按分类医生意见）

1. **先看标题和主要结局的「研究重点」**：这个试验真正要研究什么，而不是它顺带涉及哪个病。
   例：「肿瘤患者的生活质量」重点在生活质量 → `NONDIS 非疾病`，不是 `C04 肿瘤`。
2. **判断不了时，再看「目的」「对象」「干预」综合判断**。
3. 研究重点本身不是疾病（生活质量、行为/教育、正常人体生理、健康人）→ `NONDIS`；
   器械/操作/卫生服务/流程评价这类研究 → `OTHER` 并说明为什么。
4. 实在判断不了 → `OTHER`，并在 `doubt` 里写清缺什么信息。

> 实测提醒：**不要**写「目的=卫生服务研究/器械可行性 → 多半 NONDIS」这种外推。
> 500 条 A/B 里这句话把 81/200 条真 `OTHER` 吞成了 `NONDIS`，总体准确率反而显著变差（p=0.028）。

Host 端为此多抓了 `StudyType`、`DesignPrimaryPurpose`、`Sex`、`MinimumAge/MaximumAge`、
`HealthyVolunteers`、`EligibilityCriteria`，单条卡片会显示「研究类型/目的 · 研究对象」。

> `primaryPurpose` 不能单独用：e-IMCI 实施效果研究在 API 里标 `TREATMENT`，
> 但入组对象是诊所和卫生工作者——实际是卫生服务研究。

## 结果

面板底部是 **结果** 区（自动化跑完的智能体判断）：

- 标题显示 `结果 · 智能体 M`；
- 列表逐条显示 `NCT · 模型类别 → 智能体类别（不一致用 * 高亮）· 研究重点 · 判断思路 · 依据`；
- **不落盘**：复核记录、智能体结果都不存浏览器本地；**关闭 DSH / 刷新页面后就没了**，需要留档就当场导出；
- **导出**：纯模型导一张；自动化导两张（模型表 / 智能体表）；类别列输出中文名称；
- **清空后台会话**：把**当前会话下的全部 subagent 会话**（含本插件起的和手动/测试起的）和单条后台会话
  **归档**，并清掉面板里的智能体结果与答案缓存。
  DSH 没有删除会话/子智能体的接口：归档后不再出现在会话列表，但父会话的「子智能体」目录仍会列出它们
  （目录是父会话的投影，只有新开会话才会是空的）。

导出列：

- 模型表：`nct_id, model_class, confidence, scope, p_other, route, top3, conditions`
- 智能体表：`nct_id, model_class, model_confidence, agent_class, agent_confidence, agent_focus, agent_reasoning, agent_evidence, agent_doubt, agent_at, conditions`

智能体表只包含被智能体判过的条目；`agent_evidence` 是 2–3 条依据用 ` | ` 连接，`agent_doubt` 是存疑说明。

## 单条

单条仍可选 **模型** 或 **智能体**；智能体走后台会话，结果在后台会话里看。
单条不涉及批量导出。

批量方式只有两档：**纯模型** / **自动化**，切换上方单选即可。

## 模型与路径

默认用 v2 模型（`model/` 目录），配置在插件目录的 `cordis.patch.yml`：

```yaml
pythonExe: '<装了 torch/transformers 的 python.exe>'
modelDir: '<repo>\model'
runDir: '<repo>\model'
```

`model/` 下需要：`config.json`、`model.safetensors`、`tokenizer.json`、`tokenizer_config.json`、
`label_map.json`（这几项从 Release 下载）以及仓库里自带的 `abstain_head.json`
（冻结 [CLS] + 逻辑回归的「是否无法归类」头）。
删掉它不会报错，只是面板退回原来的三档路由、不再标「未分类」。

模型在 Host 侧起 Python 跑：单条约 10–15 秒（每次重新加载），批量只加载一次。
模型调用在 Host 侧串行排队，避免两个进程抢显存。

## 边界

- 只支持 NCT 号；condition 文本不再接受。
- 批量模型上限 5000 条。
- 批量不做人工复核；记录不跨页面保存（关闭 DSH 即清空），要留档请当场导出 CSV。
- 改了 Host 端（index.js / python）需要重启 DSH；只改 client.js 刷新页面即可。
