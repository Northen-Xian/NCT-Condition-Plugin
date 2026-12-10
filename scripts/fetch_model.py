#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""下载模型权重（GitHub Release 附件）并解压到 model/。

用法：
    python scripts/fetch_model.py --zip model-v2.zip
    python scripts/fetch_model.py --url https://github.com/<you>/<repo>/releases/download/v2/model-v2.zip
    CT_MODEL_URL=... python scripts/fetch_model.py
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
    parser.add_argument("--url", default=os.environ.get("CT_MODEL_URL", ""), help="Release 附件直链")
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
    elif args.url:
        archive = download(args.url)
    else:
        print("需要 --zip 或 --url（或设置 CT_MODEL_URL）", file=sys.stderr)
        return 2

    with zipfile.ZipFile(archive) as bundle:
        bundle.extractall(dest)

    missing = [name for name in REQUIRED if not (dest / name).exists()]
    if missing:
        print(f"解压后缺少：{', '.join(missing)}", file=sys.stderr)
        print(f"目录：{dest}", file=sys.stderr)
        return 2

    size = sum((dest / name).stat().st_size for name in REQUIRED) / 1024 / 1024
    print(f"模型就绪：{dest}（{size:.0f} MB）")
    print("把 plugin/cordis.patch.yml 里的 modelDir / runDir 指向这个目录即可。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
