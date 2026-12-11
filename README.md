# Clinical Trial Condition Lookup

DeepSeek Harness (DSH) 插件 + 微调好的 PubMedBERT/BiomedBERT 分类器：按 **NCT 号**查阅 ClinicalTrials.gov，
辅助判断试验的 condition 属于 24 个 MeSH 疾病大类中的哪一类。

三种用法：

- **模型判断**：本地跑微调模型，给出类别、置信度、top3；
- **智能体判断**：把试验的官方登记内容交给 DSH 智能体，由它读页面给结论；
- **自己看**：一键打开 ClinicalTrials.gov 原页面。

支持单条和批量（CSV 名单）。

> 仅供研究使用，不是医疗器械，不构成临床决策依据。

## 目录

```
plugin/     DSH 插件（面板 + Host 路由 + Python 推理脚本）
model/      模型目录（权重不随仓库分发，见 model/README.md）
scripts/    下载模型的脚本
examples/   批量输入样例
```

## 模型

- 基座：`microsoft/BiomedNLP-BiomedBERT-base-uncased-abstract-fulltext`（MIT）
- 任务：24 类单标签分类（C01…C26 的子集 + MENT + NONDIS）
- 输入：`title / conditions / interventions / primary outcomes` 四段文本
- 指标（held-out test 13,294 条）：accuracy 92.99%，macro-F1 0.8795
- 权重约 418 MB，**放在 GitHub Release 附件**，不占 LFS 额度

### 下载模型

到本仓库的 **Releases** 页面下载 `model-v2.zip`，然后：

```bash
python scripts/fetch_model.py --zip model-v2.zip
# 或直接给直链
python scripts/fetch_model.py --url https://github.com/Northen-Xian/clinicaltrial-conditon-model_plugin/releases/download/v2/model-v2.zip
```

脚本会把 `config.json / model.safetensors / tokenizer.json / tokenizer_config.json / label_map.json`
解压到 `model/`。


## 模型表现

当前 V2 模型在测试集的逐类 F1，从高到低：

| 排名 | 代码 | 类别 | F1 | 测试样本数 |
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

总体：macro-F1 = **0.8795**，weighted-F1 = **0.9295**。

我的推荐是把模型置信度低于0.8的，以及表格里F1低于0.9的全部扔给智能体校正一遍。

## 安装（DSH）

### 1. 准备

- DSH Desktop 或 `dsh web`，profile 可用（下文以 `desktop` 为例）
- Python 3.10+，装好 `torch`、`transformers`、`numpy`（CPU 可跑，CUDA 更快）
- 模型已按上一节下载到 `model/`

### 2. 指向你的路径

把 `plugin/cordis.patch.yml.example` 复制成 `plugin/cordis.patch.yml`，填三处：

```yaml
config:
  pythonExe: 'C:\path\to\python.exe'      # 装了 torch 的解释器
  modelDir:  '<repo>\model'               # 本仓库的 model 目录
  runDir:    '<repo>\model'               # 同一个目录（里面要有 label_map.json）
```

> 也可以不写 `cordis.patch.yml`，装好后在 profile 的 `cordis.patch.yml` 里覆盖同样的三项
> （patch 会整体替换 `config`，字段要写全：`apiBase`、`fetchTimeoutMs`、`pythonExe`、`modelDir`、`runDir`、`predictTimeoutMs`）。

### 3. 安装插件

- **界面**：设置 → 插件 → 添加插件 → 选择本地目录 `plugin/`；
- 或按 DSH 的 `install_bundle` 流程安装该目录。
- 当然直接让AI安装也不是不行（）

安装后 **重启 DSH**（Host 端要注册取数与推理路由）。

### 4. 使用

- 会话标题栏 **「查阅」** 按钮，或右侧栏 **+** → **临床试验查阅**；
- 单条：输入 `NCT04769414`，选 **模型** 或 **智能体**，点 **查阅**；
- 批量：选择 CSV（需 `Nct` 列，可选 `brief_title`/`conditions`/`Interventions_treatment`/`primary_outcomes_clean`），点 **批量查阅**；
  模型引擎会做**三档路由**并写进导出 CSV 的 `route` 列：
  `review`（置信度 < 0.8，进人工复核）、`audit`（高置信度里稳定抽 4%，用来估计错误率）、`auto`（其余自动采纳）；
- **一键全自动校正**：点 **全自动校正**，模型跑全量后自动把 `review`+`audit` 分批（每批 25 条）交给智能体，
  全部跑完一次性列出 `模型 → 智能体` 结果（不一致标 `*`），导出 CSV 带 `agent_label / agent_confidence / agent_reason`；
- **结果面板**：底部常驻 `人工 N · 智能体 M` 汇总，可 **导出结果 CSV**（浏览器下载，类别列输出中文名称、不带代码）；
  `final_class` 按"人工 > 智能体 > 模型"合成；**清空后台会话** 按钮会解除绑定并清理缓存的答案文件；
- 模型引擎可 **导出结果 CSV**。

样例名单见 `examples/sample_batch.csv`。
这里解释一下`primary_outcomes_clean`，这个是原始数据里的"Primary_Measures1", "Primary_Measures2", "Primary_Measures3"这三列的聚合，你可以先把需要的变量全部复制到一个excel表里，然后在`examples`找到对应的处理脚本`merge_primary_measures.py`，让AI跑一下也行。
或者拿脚本直接问AI，AI会明白的（）

## 隐私与密钥

- **不需要任何 API key**。模型在本地跑，插件只访问 `clinicaltrials.gov` 的公开 API。
- 插件不上传数据、不写外部存储；批量结果只在浏览器里生成、由你导出。
- 仓库里不含任何凭据、路径或本机配置。

## 模型推理性能

| 场景 | 耗时 |
|---|---|
| 模型加载（每次单条调用重新加载） | 8–15 秒 |
| 批量 1,000 条（加载一次） | 约 1 分钟（CUDA） |
这个数据是AI编的，不过确实挺快的我保证。

## 目录结构

```
plugin/
  index.js                 Host：/ct-lookup/study、/predict、/predict-batch
  client.js                面板：单条 + 批量，引擎二选一
  python/predict.py        单条推理
  python/predict_batch.py  批量推理（一次加载）
  python/requirements.txt
  locale/ docs/ icon.svg
  cordis.patch.yml.example
model/README.md             模型说明与放置方式
scripts/fetch_model.py      从 Release 下载并解压权重
examples/sample_batch.csv
```

## License

代码 MIT。模型权重是基于 BiomedBERT（MIT）微调的派生作品，同样以 MIT 提供；使用时请保留基座模型署名。
训练数据来自 ClinicalTrials.gov 的公开登记信息。
