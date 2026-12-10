#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""单条推理：给 Host 调用，输出类别 + 置信度 + top3。

输入 JSON 文件：{"title": "...", "conditions": "...", "interventions": "...", "outcomes": "..."}
输出 JSON 文件：{"label": "C04", "name": "肿瘤", "confidence": 0.98,
                "top3": [{"code": "C04", "name": "肿瘤", "prob": 0.98}, ...],
                "device": "cuda", "elapsed_ms": 1234}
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

# 类别中文名兜底（run_dir 里没有 label_map.csv 时用）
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


def load_names(run_dir: Path):
    names = {}
    for path in (run_dir / "label_map.csv", run_dir / "doctor_package" / "06_类别定义_24类.csv"):
        if not path.exists():
            continue
        try:
            import csv

            with open(path, encoding="utf-8-sig", newline="") as handle:
                for row in csv.DictReader(handle):
                    code = (row.get("code") or row.get("类别代码") or "").strip()
                    name = (row.get("name_zh") or row.get("类别名称") or "").strip()
                    if code and name:
                        names[code] = name
        except Exception as error:  # noqa: BLE001
            print(f"[predict] names from {path} failed: {error}", file=sys.stderr)
        if names:
            break
    for code, name in CLASS_NAMES.items():
        names.setdefault(code, name)
    return names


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
        print(f"[predict] 模型目录不存在：{model_dir}", file=sys.stderr)
        return 2
    label_json = run_dir / "label_map.json"
    if not label_json.exists():
        print(f"[predict] 缺少 label_map.json：{label_json}", file=sys.stderr)
        return 2

    record = json.loads(Path(args.input_path).read_text(encoding="utf-8"))
    text = build_text(record)
    if not text:
        print("[predict] 输入为空", file=sys.stderr)
        return 2

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    tokenizer = AutoTokenizer.from_pretrained(str(model_dir))
    model = AutoModelForSequenceClassification.from_pretrained(str(model_dir)).to(device)
    model.eval()

    labels = {int(k): v for k, v in json.loads(label_json.read_text(encoding="utf-8"))["id2label"].items()}
    names = load_names(run_dir)

    with torch.no_grad():
        encoded = tokenizer([text], padding=True, truncation=True, max_length=MAX_LEN, return_tensors="pt").to(device)
        probs = torch.softmax(model(**encoded).logits, dim=-1).float().cpu().numpy()[0]

    order = np.argsort(-probs)[:3]
    top3 = [
        {"code": labels[int(index)], "name": names.get(labels[int(index)], ""), "prob": float(probs[index])}
        for index in order
    ]
    result = {
        "label": top3[0]["code"],
        "name": top3[0]["name"],
        "confidence": top3[0]["prob"],
        "top3": top3,
        "device": str(device),
        "elapsed_ms": int((time.time() - started) * 1000),
    }
    Path(args.output_path).write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    print(f"[predict] {result['label']} {result['confidence']:.3f} on {device} in {result['elapsed_ms']} ms", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
