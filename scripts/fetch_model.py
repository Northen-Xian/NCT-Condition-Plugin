#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""下载模型权重（GitHub Release 附件）并解压到 model/。

用法：
    python scripts/fetch_model.py                 # 用默认 Release 链接
    python scripts/fetch_model.py --zip model-v2.zip
    python scripts/fetch_model.py --url <直链>
    CT_MODEL_URL=... python scripts/fetch_model.py

说明：`model/abstain_head.json` 随仓库提供，不需要从 Release 下载；
      解压只覆盖 zip 里的文件（config.json / model.safetensors / tokenizer* / label_map.json）。
"""

import argparse
import os
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DEST = ROOT / "model"
DEFAULT_URL = (
    "https://github.com/Northen-Xian/NCT-Condition-Plugin/releases/download/"
    "Pubmed-BERT%E5%BE%AE%E8%B0%83/model-v2.zip"
)
REQUIRED = ["config.json", "model.safetensors", "tokenizer.json", "tokenizer_config.json", "label_map.json"]


def download(url: str) -> Path:
    tmp = Path(tempfile.gettempdir()) / "ct-model-download.zip"
    print(f"下载 {url}")
    with urllib.request.urlopen(url, timeout=120) as response, open(tmp, "wb") as handle:
        total = 0
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            handle.write(chunk)
            total += len(chunk)
            if total % (50 * 1024 * 1024) < 1024 * 1024:
                print(f"  {total / 1024 / 1024:.0f} MB")
    print(f"完成：{tmp}（{tmp.stat().st_size / 1024 / 1024:.0f} MB）")
    return tmp


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default=os.environ.get("CT_MODEL_URL", DEFAULT_URL), help="Release 附件直链")
    parser.add_argument("--zip", default="", help="已经下载到本地的 zip")
    parser.add_argument("--dest", default=str(DEFAULT_DEST))
    args = parser.parse_args()

    dest = Path(args.dest)
    dest.mkdir(parents=True, exist_ok=True)

    if args.zip:
        archive = Path(args.zip)
        if not archive.exists():
            print(f"找不到 {archive}", file=sys.stderr)
            return 2
    else:
        archive = download(args.url)

    with zipfile.ZipFile(archive) as bundle:
        bundle.extractall(dest)

    missing = [name for name in REQUIRED if not (dest / name).exists()]
    if missing:
        print(f"解压后缺少：{', '.join(missing)}", file=sys.stderr)
        print(f"目录：{dest}", file=sys.stderr)
        return 2

    size = sum((dest / name).stat().st_size for name in REQUIRED) / 1024 / 1024
    print(f"模型就绪：{dest}（{size:.0f} MB）")
    if not (dest / "abstain_head.json").exists():
        print("提示：model/abstain_head.json 缺失（仓库自带），没有它插件仍可运行，只是不会标「未分类」。")
    print("把 plugin/cordis.patch.yml 里的 modelDir / runDir 指向这个目录即可。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
