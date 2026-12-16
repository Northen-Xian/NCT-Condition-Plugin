#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""批量推理：一次加载模型，判完整张表。

输入 JSON：{"items": [{"title","conditions","interventions","outcomes"}, ...]}
输出 JSON：
    {"predictions": [{"label","name","confidence","top3","p_other","scope"}, ...],
     "device", "elapsed_ms"}

`p_other` / `scope` 来自 `run_dir/abstain_head.json`；文件不存在时退化为旧行为
（scope 恒为 "in"、p_other 为 null）。
"""

import argparse
import json
import math
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

import numpy as np  # noqa: E402
import torch  # noqa: E402
from transformers import AutoModelForSequenceClassification, AutoTokenizer  # noqa: E402

MAX_LEN = 256
BATCH = 32

CLASS_NAMES = {
    "C01": "感染性疾病", "C04": "肿瘤", "C05": "肌肉骨骼疾病", "C06": "消化系统疾病",
    "C07": "口腔颌面疾病", "C08": "呼吸道疾病", "C09": "耳鼻喉疾病", "C10": "神经系统疾病",
    "C11": "眼科疾病", "C12": "泌尿生殖疾病", "C14": "心血管疾病", "C15": "血液和淋巴疾病",
    "C16": "先天性、遗传性及新生儿疾病与异常", "C17": "皮肤和结缔组织疾病",
    "C18": "营养和代谢疾病", "C19": "内分泌系统疾病", "C20": "免疫系统疾病",
    "C21": "环境源疾病", "C23": "病理状况、体征和症状", "C24": "职业病",
    "C25": "化学诱导疾病", "C26": "创伤和损伤", "MENT": "心理疾病（精神与行为障碍）",
    "NONDIS": "非疾病",
}


def clean(value):
    if value is None:
        return ""
    text = str(value).strip()
    return "" if text.upper() in {"NA", "NAN", "NONE"} else text


def build_text(record):
    parts = []
    title = clean(record.get("title"))[:300]
    conditions = clean(record.get("conditions"))[:2000]
    interventions = clean(record.get("interventions"))[:1500]
    outcomes = clean(record.get("outcomes"))[:1500]
    if title:
        parts.append("title: " + title)
    if conditions:
        parts.append("conditions: " + conditions)
    if interventions:
        parts.append("interventions: " + interventions)
    if outcomes:
        parts.append("outcomes: " + outcomes)
    return " [SEP] ".join(parts)


def load_head(run_dir: Path):
    path = run_dir / "abstain_head.json"
    if not path.exists():
        print(f"[batch] 未找到 {path}，跳过无法归类判断", file=sys.stderr)
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return {
            "mean": np.asarray(data["mean"], dtype=np.float64),
            "std": np.asarray(data["std"], dtype=np.float64),
            "coef": np.asarray(data["coef"], dtype=np.float64),
            "intercept": float(data["intercept"]),
            "threshold": float(data["threshold"]),
        }
    except Exception as error:  # noqa: BLE001
        print(f"[batch] abstain_head.json 读取失败：{error}", file=sys.stderr)
        return None


def other_probs(head, cls_matrix):
    z = (cls_matrix.astype(np.float64) - head["mean"]) / head["std"]
    logits = z @ head["coef"] + head["intercept"]
    return 1.0 / (1.0 + np.exp(-np.clip(logits, -30, 30)))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--in", dest="input_path", required=True)
    parser.add_argument("--out", dest="output_path", required=True)
    parser.add_argument("--model-dir", required=True)
    parser.add_argument("--run-dir", required=True)
    args = parser.parse_args()

    started = time.time()
    model_dir = Path(args.model_dir)
    run_dir = Path(args.run_dir)
    if not (model_dir / "config.json").exists():
        print(f"[batch] 模型目录不存在：{model_dir}", file=sys.stderr)
        return 2
    label_json = run_dir / "label_map.json"
    if not label_json.exists():
        print(f"[batch] 缺少 label_map.json：{label_json}", file=sys.stderr)
        return 2

    items = json.loads(Path(args.input_path).read_text(encoding="utf-8")).get("items") or []
    if not items:
        print("[batch] items 为空", file=sys.stderr)
        return 2

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    torch.set_grad_enabled(False)
    tokenizer = AutoTokenizer.from_pretrained(str(model_dir))
    model = AutoModelForSequenceClassification.from_pretrained(str(model_dir)).to(device)
    model.eval()
    labels = {int(k): v for k, v in json.loads(label_json.read_text(encoding="utf-8"))["id2label"].items()}
    head = load_head(run_dir)

    predictions = []
    for start in range(0, len(items), BATCH):
        chunk = items[start:start + BATCH]
        texts = [build_text(item) for item in chunk]
        encoded = tokenizer(texts, padding=True, truncation=True, max_length=MAX_LEN, return_tensors="pt").to(device)
        output = model(**encoded, output_hidden_states=True)
        probs = torch.softmax(output.logits, dim=-1).float().cpu().numpy()
        cls_matrix = output.hidden_states[-1][:, 0, :].float().cpu().numpy()
        p_others = other_probs(head, cls_matrix) if head is not None else None
        for row_index, row in enumerate(probs):
            order = np.argsort(-row)[:3]
            top3 = [
                {"code": labels[int(i)], "name": CLASS_NAMES.get(labels[int(i)], ""), "prob": float(row[i])}
                for i in order
            ]
            p_other = float(p_others[row_index]) if p_others is not None else None
            predictions.append({
                "label": top3[0]["code"], "name": top3[0]["name"],
                "confidence": top3[0]["prob"], "top3": top3,
                "p_other": p_other,
                "scope": "out" if (head is not None and p_other >= head["threshold"]) else "in",
            })

    result = {"predictions": predictions, "device": str(device), "elapsed_ms": int((time.time() - started) * 1000)}
    Path(args.output_path).write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    flagged = sum(1 for item in predictions if item["scope"] == "out")
    print(f"[batch] {len(predictions)} items on {device} in {result['elapsed_ms']} ms, scope=out {flagged}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
