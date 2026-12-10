#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""批量推理：一次加载模型，判完整张表。

输入 JSON：{"items": [{"title","conditions","interventions","outcomes"}, ...]}
输出 JSON：{"predictions": [{"label","name","confidence","top3":[...]}], "device", "elapsed_ms"}
"""

import argparse
import json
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

    predictions = []
    for start in range(0, len(items), BATCH):
        chunk = items[start:start + BATCH]
        texts = [build_text(item) for item in chunk]
        encoded = tokenizer(texts, padding=True, truncation=True, max_length=MAX_LEN, return_tensors="pt").to(device)
        probs = torch.softmax(model(**encoded).logits, dim=-1).float().cpu().numpy()
        for row in probs:
            order = np.argsort(-row)[:3]
            top3 = [
                {"code": labels[int(i)], "name": CLASS_NAMES.get(labels[int(i)], ""), "prob": float(row[i])}
                for i in order
            ]
            predictions.append({"label": top3[0]["code"], "name": top3[0]["name"],
                                "confidence": top3[0]["prob"], "top3": top3})

    result = {"predictions": predictions, "device": str(device), "elapsed_ms": int((time.time() - started) * 1000)}
    Path(args.output_path).write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    print(f"[batch] {len(predictions)} items on {device} in {result['elapsed_ms']} ms", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
