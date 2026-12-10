#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
merge_primary_measures.py
=========================
把 Primary_Measures1–3 合并成一列 primary_outcomes_clean。

规则（与训练数据准备一致）：
    1. 三个字段用 | 拼接；
    2. 按 | 拆分，去空白、去 NA/空值；
    3. 去重（保留首次出现顺序）；
    4. 用 " | " 重新拼接，截断到 1500 字符。

用法：
    E:\\Anaconda3\\envs\\data_analysis\\python.exe -X utf8 ^
        trial_bert\\merge_primary_measures.py

默认：
    输入  trial_bert\\师姐5000条测试.xlsx
    输出  trial_bert\\师姐5000条测试_merged.xlsx
          trial_bert\\师姐5000条测试_merged.csv
"""

import argparse
import re
from pathlib import Path

import pandas as pd

BASE = Path(__file__).resolve().parent
MEASURE_COLS = ["Primary_Measures1", "Primary_Measures2", "Primary_Measures3"]
OUT_COL = "primary_outcomes_clean"
MAX_LEN = 1500


def merge_measures(row) -> str:
    parts, seen = [], set()
    for col in MEASURE_COLS:
        value = row.get(col, "")
        if pd.isna(value):
            continue
        for piece in str(value).split("|"):
            piece = re.sub(r"\s+", " ", piece).strip()
            if not piece or piece.upper() in ("NA", "NAN", "NONE"):
                continue
            if piece in seen:
                continue
            seen.add(piece)
            parts.append(piece)
    return " | ".join(parts)[:MAX_LEN]


def main():
    ap = argparse.ArgumentParser(description="合并 Primary_Measures1-3")
    ap.add_argument("--input", default=str(BASE / "师姐1000条.xlsx"))
    ap.add_argument("--out-prefix", default=str(BASE / "师姐1000条测试_merged"))
    args = ap.parse_args()

    input_path = Path(args.input)
    out_prefix = Path(args.out_prefix)
    out_xlsx = out_prefix.with_suffix(".xlsx")
    out_csv = out_prefix.with_suffix(".csv")

    if not input_path.exists():
        raise SystemExit(f"找不到输入文件：{input_path}")

    df = pd.read_excel(input_path, sheet_name=0, dtype=str).fillna("")
    missing = [c for c in MEASURE_COLS if c not in df.columns]
    if missing:
        raise SystemExit(f"缺少列：{missing}\n实际列：{list(df.columns)}")

    df[OUT_COL] = df.apply(merge_measures, axis=1)
    nonempty = int((df[OUT_COL].str.len() > 0).sum())

    print(f"输入：{input_path}")
    print(f"行数：{len(df):,}；列数：{len(df.columns):,}")
    print(f"{OUT_COL} 非空：{nonempty:,} / {len(df):,}")
    print("示例：")
    for _, r in df.head(3).iterrows():
        print(f"  {r.get('Nct', '')} | {r[OUT_COL][:160]}")

    try:
        df.to_excel(out_xlsx, index=False)
        df.to_csv(out_csv, index=False, encoding="utf-8-sig")
    except PermissionError as e:
        raise SystemExit(f"写入失败（文件可能被 Excel 占用）：{e}")

    print(f"输出：{out_xlsx}")
    print(f"输出：{out_csv}")


if __name__ == "__main__":
    main()
