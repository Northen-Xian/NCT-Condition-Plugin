# 模型目录

权重不随仓库分发（GitHub 普通文件上限 100 MB，LFS 免费额度也不适合 418 MB 的公开分发）。
请到本仓库的 **Releases** 下载 `model-v2.zip`，或用脚本：

```bash
python scripts/fetch_model.py
# 或指定本地 zip / 直链
python scripts/fetch_model.py --zip model-v2.zip
python scripts/fetch_model.py --url <release-asset-url>
```

解压后这个目录应当包含：

```
config.json
model.safetensors
tokenizer.json
tokenizer_config.json
label_map.json
abstain_head.json      # 随仓库提供，不需要下载
```

`abstain_head.json` 是「是否无法归类」线性头的参数（冻结 [CLS] + 逻辑回归），
随仓库提交；插件从 `runDir` 读取它。删掉它不会报错，只是不标「未分类」。
插件配置里 `modelDir` 和 `runDir` 都指向本目录。

## 模型信息

- 基座：`microsoft/BiomedNLP-BiomedBERT-base-uncased-abstract-fulltext`
- 任务：24 类单标签分类（C01…C26 的子集 + MENT + NONDIS）
- 输入：`title / conditions / interventions / primary outcomes`
- 权重：约 418 MB（FP32 safetensors）
- 许可证：MIT（派生自 BiomedBERT）
