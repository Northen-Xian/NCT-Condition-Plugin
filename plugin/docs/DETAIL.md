# 临床试验查阅（插件说明）

只认 **NCT 号**。单条和批量两种用法，判断引擎二选一：**本地模型** 或 **智能体**。

安装与配置见仓库根目录的 `README.md`。

## 单条

1. 输入 NCT 号，例如 `NCT04769414`。
2. 选引擎：
   - **模型**：调本地微调模型，面板显示类别、置信度、top3；
   - **智能体**：把这条试验的条件/MeSH/摘要和要求发进当前会话，回答出现在对话里。
3. **查阅** 执行；**打开页面** 直接开 `clinicaltrials.gov/study/NCT…`。
4. 输入 NCT 时面板会先显示官方登记：标题、条件、MeSH、摘要、登记版本日期。

## 批量

1. 点 **选择名单 CSV**，选一个带 `Nct` 列的文件（可选列：`brief_title`、`conditions`、
   `Interventions_treatment`、`primary_outcomes_clean`）。
2. 点 **批量查阅**，按上方选定的引擎执行：
   - 模型：一次加载判完整张表，出表格，可导出；
   - 智能体：把 NCT 列表发进会话逐条判断，受消息长度限制每批 20 条，按钮变 **继续发送**。
3. **导出结果 CSV**：`nct_id, model_label, model_name, confidence, top3, conditions`。

批量只用一个引擎，切换上方单选即可。

## 配置

Host 端三项路径（`pythonExe` / `modelDir` / `runDir`）写在插件的 `cordis.patch.yml`，
字段含义见 `cordis.patch.yml.example`。

## 边界

- 只支持 NCT 号。
- 批量模型上限 5000 条。
- 面板不保存结果；导出 CSV 才是留档。
- 改了 Host 端（index.js / python）需要重启 DSH；只改 client.js 刷新页面即可。
