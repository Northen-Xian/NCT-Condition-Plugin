# Clinical Trial Condition Lookup

DeepSeek Harness (DSH) 插件 + 微调好的 BiomedBERT 分类器：按 **NCT 号**查阅 ClinicalTrials.gov，
辅助判断试验的 condition 属于 24 个 MeSH 疾病大类中的哪一类；判不了/不属于分类体系的，会明确标「未分类」。

- **单条**：本地模型给「类别 + 置信度 + top3 + 体系外概率」，或让智能体在后台会话里看页面；也可直接打开 ClinicalTrials.gov。
- **批量 · 纯模型**：模型判完整张表，按四档路由（自动 / 待复核 / 抽检 / 未分类）导出。
- **批量 · 自动化**：模型先判，把「未分类 / 待复核 / 抽检」交给**多个 subagent 并行**复核，
  每条返回「类别 + 研究重点 + 判断思路 + 依据 + 存疑」，导出模型、智能体两张表。

> 仅供研究使用，不是医疗器械，不构成临床决策依据。

## 目录

```
plugin/     DSH 插件（面板 + Host 路由 + Python 推理脚本）
model/      模型目录：权重从 Release 下载；abstain_head.json 随仓库自带
scripts/    下载模型（fetch_model.py）与一键安装（install.py）
examples/   批量输入样例与字段整理脚本
```

## 模型

- 基座：`microsoft/BiomedNLP-BiomedBERT-base-uncased-abstract-fulltext`（MIT）
- 主任务：24 类单标签分类（C01…C26 的子集 + MENT + NONDIS）
- 输入：`title / conditions / interventions / primary outcomes` 四段文本
- 指标（held-out test 13,294 条）：accuracy **92.99%**，macro-F1 **0.8795**，weighted-F1 0.9295
- 额外输出：`p_other` + `scope`（`in` / `out`）——冻结主模型 `[CLS]` 训的线性头，用来判断
  「这条试验是不是不属于 24 类疾病体系」。医生判 `OTHER` 的样本里能认出约 7 成，正常试验误标约 6%。
  该头参数在 `model/abstain_head.json`（60 KB，随仓库提供），**无需重训主模型**。
- 权重约 418 MB，放在 GitHub Release 附件，不进 Git。

### 下载模型

到本仓库的 **Releases** 页面下载 `model-v2.zip`，然后任选一种：

```bash
python scripts/fetch_model.py                      # 用默认 Release 链接
python scripts/fetch_model.py --zip model-v2.zip   # 已手动下载
python scripts/fetch_model.py --url <release-asset-url>
```

脚本把 `config.json / model.safetensors / tokenizer.json / tokenizer_config.json / label_map.json`
解压到 `model/`。`abstain_head.json` 已在仓库里，不需要下载。

> `model-v2.zip` 就是当前 v2 权重（2026-12-11 上传的 Release 附件）；仓库里的 `model/config.json`、
> `tokenizer.json`、`tokenizer_config.json`、`label_map.json` 与训练产出的 v2 模型一致。

### 逐类 F1（测试集）

| 排名 | 代码 | 类别 | F1 | 测试样本 |
|---:|---|---|---:|---:|
| 1 | C04 | 肿瘤 | 0.9835 | 2,391 |
| 2 | C11 | 眼科疾病 | 0.9768 | 323 |
| 3 | C15 | 血液和淋巴疾病 | 0.9614 | 170 |
| 4 | C01 | 感染性疾病 | 0.9608 | 1,019 |
| 5 | C06 | 消化系统疾病 | 0.9574 | 394 |
| 6 | C14 | 心血管疾病 | 0.9568 | 809 |
| 7 | C18 | 营养和代谢疾病 | 0.9559 | 1,027 |
| 8 | C05 | 肌肉骨骼疾病 | 0.9479 | 511 |
| 9 | MENT | 心理疾病 | 0.9330 | 939 |
| 10 | C08 | 呼吸道疾病 | 0.9295 | 506 |
| 11 | C10 | 神经系统疾病 | 0.9276 | 942 |
| 12 | C07 | 口腔颌面疾病 | 0.9220 | 212 |
| 13 | C09 | 耳鼻喉疾病 | 0.9167 | 60 |
| 14 | C12 | 泌尿生殖疾病 | 0.9105 | 526 |
| 15 | C17 | 皮肤和结缔组织疾病 | 0.9060 | 262 |
| 16 | C19 | 内分泌系统疾病 | 0.8868 | 54 |
| 17 | C26 | 创伤和损伤 | 0.8864 | 252 |
| 18 | NONDIS | 非疾病 | 0.8778 | 1,888 |
| 19 | C20 | 免疫系统疾病 | 0.8447 | 103 |
| 20 | C23 | 病理状况、体征和症状 | 0.8194 | 770 |
| 21 | C25 | 化学诱导疾病 | 0.7317 | 42 |
| 22 | C16 | 先天性、遗传性及新生儿疾病与异常 | 0.7090 | 84 |
| 23 | C24 | 职业病 | 0.7059 | 7 |
| 24 | C21 | 环境源疾病 | 0.5000 | 3 |

## 安装（DSH）

### 1. 环境要求

- DSH Desktop 或 `dsh web`，profile 可用（下文以 `desktop` 为例）
- Python 3.10+，装好 `torch`、`transformers`、`numpy`（`plugin/python/requirements.txt`；CPU 可跑，CUDA 更快）
- 模型已按上一节下载到 `model/`
- 想用「自动化」批量：DSH 需要带 `subagents` 服务且注册了 `spawn` provider 的较新版本。
  面板启动时会调 `GET /ct-lookup/agent-status` 自检，不支持时「自动化」按钮不可用、并提示只能用「纯模型」。

### 2. 指向你的路径

把 `plugin/cordis.patch.yml.example` 复制成 `plugin/cordis.patch.yml`，改三处路径：

```yaml
config:
  pythonExe: 'C:\path\to\python.exe'              # 装了 torch / transformers 的解释器
  modelDir:  'C:\path\to\NCT-Condition-Plugin\model'
  runDir:    'C:\path\to\NCT-Condition-Plugin\model'   # 同一个目录（要有 label_map.json）
```

> 也可以不写 `plugin/cordis.patch.yml`，装好后在 profile 的 `cordis.patch.yml` 里覆盖同样的字段
> （patch 会整体替换 `config`，字段要写全：`apiBase`、`fetchTimeoutMs`、`pythonExe`、`modelDir`、`runDir`、`predictTimeoutMs`）。

### 3. 安装插件

- **界面**：设置 → 插件 → 添加插件 → 选择本地目录 `plugin/`；
- 或按 DSH 的 `install_bundle` 流程安装该目录。

安装后 **重启 DSH**（Host 端要注册取数与推理路由），再刷新页面。

### 3'. 交给 AI 一键部署（可选）

把下面这段直接发给你的 DSH 智能体（它需要能执行命令 / 读写文件），它会把下载、配置、注册一次做完：

```
请把 https://github.com/Northen-Xian/NCT-Condition-Plugin 部署成我的 DSH 插件：
1. git clone 到一个本地目录（例如 ~/NCT-Condition-Plugin）；
2. 找一个装了 torch/transformers/numpy 的 Python（没有就先 pip install -r plugin/python/requirements.txt）；
3. 用那个 Python 运行 python scripts/install.py（会自动下载模型、生成 plugin/cordis.patch.yml、
   把 @local/clinical-trial-lookup 登记进当前 DSH profile）；
4. 完成后告诉我重启 DSH，并说明怎么在面板里打开「临床试验查阅」。
不要修改我的其它插件和配置；每一步出错就把错误原样告诉我。
```

`scripts/install.py` 做的事（幂等、可重复运行）：

1. 检查 `model/`，缺文件就调用 `scripts/fetch_model.py` 下载；
2. 检查 `--python`（默认当前解释器）里的 `torch / transformers / numpy`；
3. 生成 `plugin/cordis.patch.yml`（自动填 `pythonExe / modelDir / runDir` 绝对路径）；
4. 在 `~/.dsh/profiles/<profile>/package.json` 里登记依赖 + `dsh.profile.bundles`，
   并在 `node_modules/@local/` 下建立指向 `plugin/` 的链接（Windows 用 junction，不需要管理员）。

支持 `--dry-run`（只打印不改）、`--profile-dir`、`--python`、`--skip-model`。

### 4. 使用

首先介绍一下输入.csv的构建。在文件夹“example”里提供了一个脚本，只需要将原始数据中的“Nct、brief_title、conditions、Interventions_treatment、Primary_Measures1、Primary_Measures2、Primary_Measures3”
<img width="1018" height="24" alt="image" src="https://github.com/user-attachments/assets/259cb699-1349-4148-9516-f4af2592655b" />
五列复制到.xlsx中，然后改一下地址，运行脚本即可得到输入的数据。示例的文件我也放在了example文件夹里


- 会话标题栏 **「查阅」** 按钮，或右侧栏 **+** → **临床试验查阅**；
- **单条**：输入 NCT 号，选择 **模型** 或 **智能体**，点 **查阅**；
- **批量**：点 **选择名单 CSV**（需 `Nct` 列，可选 `brief_title` / `conditions` / `Interventions_treatment` / `primary_outcomes_clean`），
  选批量方式后点 **开始**：
  - **纯模型**：模型判完整张表 → 四档路由 → 导出 `ct_lookup_model_*.csv`；
  - **自动化**：模型先判，然后把「未分类 / 待复核 / 抽检」交给多个 subagent 并行复核
    （每批 15 条、同时最多 4 个；2 秒轮询进度，状态栏显示 `智能体判断中… N/M · 批次 x/y`）→
    导出 `ct_lookup_model_*.csv` 和 `ct_lookup_agent_*.csv` 两张表。这里推荐使用自动化。
- **自动四档路由**（`route` 列）：
  - `other` 未分类：模型认为可能不属于 24 类疾病体系 → 自动化里交给智能体；
  - `review` 待复核：置信度 `< 0.8` → 自动化里交给智能体；
  - `audit` 抽检：高置信度里按稳定哈希抽 4%（用于估计"自信地错"的比例，同一份名单每次抽到同一批）；
  - `auto` 自动：其余直接采纳。
- **批量不做人工复核**：面板里没有复核/改判入口，人工只负责导出最终结果。
- **结果不落盘**：不存浏览器本地、不跨页面；关闭 DSH / 刷新页面即清空，要留档请当场导出。
- **清空后台会话**：归档本插件起的 subagent 会话与单条后台会话、清掉面板里的智能体结果与答案缓存。
  （DSH 没有删除会话/子智能体的接口：归档后不在会话列表里，但父会话的「子智能体」目录仍会列出它们。）

### 导出列

- 模型表：`nct_id, model_class, confidence, scope, p_other, route, top3, conditions`
- 智能体表：`nct_id, model_class, model_confidence, agent_class, agent_confidence, agent_focus, agent_reasoning, agent_evidence, agent_doubt, agent_at, conditions`

`agent_evidence` 是 2–3 条依据（用 ` | ` 连接，每条引用登记信息里的具体字段）；`agent_reasoning` 是 2–3 句判断思路；
`agent_doubt` 是存疑说明（判断不了/为什么不属于）。类别列输出中文名称。

样例名单见 `examples/sample_batch.csv`。`primary_outcomes_clean` 是原始数据里
`Primary_Measures1/2/3` 三列的聚合，可参考 `examples/merge_primary_measures.py`。

## 智能体判断口径

自动化里的 subagent 按师兄的分类关注点写提示词（见 `plugin/index.js::buildAgentPrompt`）：

1. 先看标题和主要结局里的「研究重点」（例：「肿瘤患者的生活质量」重点在生活质量 → `NONDIS 非疾病`，不是 `C04 肿瘤`）；
2. 判断不了再看「研究目的」「研究对象」「干预」综合判断；
3. 研究重点本身不是疾病（生活质量、行为/教育、正常人体生理、健康人）→ `NONDIS`；
   器械/操作/卫生服务/流程评价这类研究 → `OTHER` 并说明原因；
4. 实在判断不了 → `OTHER`，并在 `doubt` 里写清缺什么信息。

> 实测提醒：不要写「目的=卫生服务研究/器械可行性 → 多半 NONDIS」这种外推——
> 500 条 A/B 里这句话把 81/200 条真 `OTHER` 吞成了 `NONDIS`，总体准确率反而显著变差（p=0.028）。

## 隐私与密钥

- **不需要任何 API key**。模型在本地跑，插件只访问 `clinicaltrials.gov` 的公开 API。
- 插件不上传数据、不写外部存储；批量结果只由浏览器导出。
- 仓库里不含任何凭据、本机路径或数据文件（`plugin/cordis.patch.yml`、`plugin/answers/` 已 gitignore）。
- 模型权重不经过本仓库 Git 历史，只通过 Release 附件分发。

## 性能

| 场景 | 耗时 |
|---|---|
| 模型加载（单条每次重新加载） | 约 8–15 秒 |
| 批量 1,000 条（加载一次，CUDA） | 约 1 分钟 |
| 自动化（每批 15 条，4 个 subagent 并行） | 取决于名单里需要复核的条数与模型速度；任务在后台跑，面板轮询进度 |
这个是AI编的，不过也不慢

## 边界

- 只支持 NCT 号；不支持直接贴 condition 文本。
- 批量模型上限 5,000 条；自动化里交给智能体复核的条目一次最多 2,000 条
  （通常只有名单的 10–20%，其余由模型直接出结果）。
- 改了 Host 端（`plugin/index.js` / `plugin/python`）需要重启 DSH；只改 `client.js` 刷新页面即可。

## License

代码 MIT。模型权重是基于 BiomedBERT（MIT）微调的派生作品，同样以 MIT 提供；使用时请保留基座模型署名。
训练数据来自 ClinicalTrials.gov 的公开登记信息。
