#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""一键部署：把本仓库安装为当前 DSH profile 的本地插件。

做四件事（幂等，可重复运行）：
  1. 检查模型文件；缺了就调 scripts/fetch_model.py 从 GitHub Release 下载；
  2. 检查 Python 依赖（torch / transformers / numpy）；
  3. 生成 plugin/cordis.patch.yml（填入 pythonExe / modelDir / runDir 的绝对路径）；
  4. 把插件登记进 DSH profile：
       - 在 <profile>/package.json 的 dependencies 里加 "@local/clinical-trial-lookup": "link:<repo>/plugin"
       - 在 dsh.profile.bundles 里加 "@local/clinical-trial-lookup"
       - 在 <profile>/node_modules/@local/ 下建立指向 plugin/ 的链接（Windows 用 junction，无需管理员）

用法：
    python scripts/install.py                       # 自动找 DSH profile（~/.dsh/profiles/...）
    python scripts/install.py --profile-dir <dir>   # 手动指定 profile 目录
    python scripts/install.py --python <exe>        # 指定装了 torch 的 Python
    python scripts/install.py --dry-run             # 只看要改什么，不落盘
    python scripts/install.py --skip-model          # 模型已就绪，跳过下载

做完后需要**重启 DSH**，在面板里就能看到「临床试验查阅」。
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLUGIN_DIR = ROOT / "plugin"
MODEL_DIR = ROOT / "model"
PATCH_FILE = PLUGIN_DIR / "cordis.patch.yml"
PACKAGE_NAME = "@local/clinical-trial-lookup"
MODEL_FILES = ["config.json", "model.safetensors", "tokenizer.json", "tokenizer_config.json", "label_map.json"]


def yaml_single_quote(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def find_profiles() -> list[Path]:
    base = Path.home() / ".dsh" / "profiles"
    found: list[Path] = []
    if base.is_dir():
        for child in sorted(base.iterdir()):
            if child.is_dir() and (child / "package.json").is_file():
                found.append(child)
    return found


def resolve_profile(explicit: str | None) -> Path:
    candidates: list[Path] = []
    if explicit:
        candidates = [Path(explicit).expanduser().resolve()]
    else:
        env_dir = os.environ.get("DSH_PROFILE_DIR", "").strip()
        if env_dir:
            candidates.append(Path(env_dir).expanduser().resolve())
        else:
            env_name = os.environ.get("DSH_PROFILE", "").strip()
            if env_name:
                candidates.append((Path.home() / ".dsh" / "profiles" / env_name).resolve())
            candidates.extend(find_profiles())
    candidates = [c for c in candidates if (c / "package.json").is_file()]
    # 去重保序
    seen: set[Path] = set()
    unique: list[Path] = []
    for c in candidates:
        if c not in seen:
            seen.add(c)
            unique.append(c)
    if not unique:
        raise SystemExit(
            "找不到 DSH profile（~/.dsh/profiles/<name>/package.json）。\n"
            "请先启动一次 DSH Desktop / dsh web，或用 --profile-dir 指定 profile 目录。"
        )
    if len(unique) > 1:
        listing = "\n".join(f"  - {c}" for c in unique)
        raise SystemExit(
            f"找到多个 DSH profile，请用 --profile-dir 指定一个：\n{listing}"
        )
    return unique[0]


def check_python(python_exe: str) -> list[str]:
    code = "import importlib.util as u; print(','.join(m for m in ('torch','transformers','numpy') if u.find_spec(m) is None))"
    try:
        out = subprocess.run(
            [python_exe, "-c", code], capture_output=True, text=True, timeout=120
        )
    except Exception as error:  # noqa: BLE001
        return [f"无法运行 {python_exe}: {error}"]
    if out.returncode != 0:
        return [f"检查依赖失败：{(out.stderr or out.stdout).strip()[:200]}"]
    missing = [m for m in out.stdout.strip().split(",") if m]
    return missing


def ensure_model(dry_run: bool) -> None:
    missing = [name for name in MODEL_FILES if not (MODEL_DIR / name).is_file()]
    if not missing:
        print(f"[1/4] 模型文件已就绪：{MODEL_DIR}")
        return
    print(f"[1/4] 缺少模型文件：{', '.join(missing)}")
    if dry_run:
        print("      （dry-run）将运行 scripts/fetch_model.py 下载到 model/")
        return
    print("      调用 scripts/fetch_model.py 从 GitHub Release 下载（约 388 MB）…")
    result = subprocess.run([sys.executable, str(ROOT / "scripts" / "fetch_model.py")])
    if result.returncode != 0:
        raise SystemExit("模型下载失败，请检查网络后重试（或手动下载 model-v2.zip 再 --zip 解压到 model/）。")
    still = [name for name in MODEL_FILES if not (MODEL_DIR / name).is_file()]
    if still:
        raise SystemExit(f"下载后仍缺少：{', '.join(still)}")


def write_patch(python_exe: str, dry_run: bool) -> None:
    text = f"""# 由 scripts/install.py 自动生成；路径变了改这里再重启 DSH 即可。
- insert:
    - id: clinical-trial-lookup
      name: '@local/clinical-trial-lookup'
      config:
        apiBase: 'https://clinicaltrials.gov/api/v2/studies/'
        fetchTimeoutMs: 20000
        pythonExe: {yaml_single_quote(python_exe)}
        modelDir: {yaml_single_quote(str(MODEL_DIR))}
        runDir: {yaml_single_quote(str(MODEL_DIR))}
        predictTimeoutMs: 300000
"""
    if dry_run:
        print(f"[3/4] （dry-run）将写入 {PATCH_FILE}")
        return
    PATCH_FILE.write_text(text, encoding="utf-8")
    print(f"[3/4] 已写入 {PATCH_FILE}")


def update_profile(profile: Path, dry_run: bool) -> None:
    pkg_path = profile / "package.json"
    data = json.loads(pkg_path.read_text(encoding="utf-8"))
    deps = data.setdefault("dependencies", {})
    plugin_posix = PLUGIN_DIR.as_posix()
    old_dep = deps.get(PACKAGE_NAME)
    deps[PACKAGE_NAME] = f"link:{plugin_posix}"
    dsh = data.setdefault("dsh", {})
    prof = dsh.setdefault("profile", {})
    bundles = prof.setdefault("bundles", [])
    added_bundle = PACKAGE_NAME not in bundles
    if added_bundle:
        bundles.append(PACKAGE_NAME)

    print(f"[4/4] profile：{profile}")
    if old_dep != deps[PACKAGE_NAME]:
        print(f"      dependencies[{PACKAGE_NAME}] = {deps[PACKAGE_NAME]}（原：{old_dep}）")
    if added_bundle:
        print(f"      bundles 追加 {PACKAGE_NAME}")
    if not old_dep and not added_bundle and old_dep == deps[PACKAGE_NAME]:
        print("      已登记，无需改动")

    # node_modules/@local/<name> -> plugin/
    local_dir = profile / "node_modules" / "@local"
    link_path = local_dir / "clinical-trial-lookup"
    target = PLUGIN_DIR.resolve()
    is_same = False
    try:
        if link_path.exists() or link_path.is_symlink():
            is_same = link_path.resolve() == target
    except OSError:
        is_same = False

    if is_same:
        print(f"      链接已存在：{link_path} -> {target}")
    elif dry_run:
        print(f"      将建立链接：{link_path} -> {target}")
    else:
        local_dir.mkdir(parents=True, exist_ok=True)
        if link_path.exists() or link_path.is_symlink():
            try:
                if link_path.is_dir() and not link_path.is_symlink():
                    os.rmdir(link_path)  # Windows junction
                else:
                    link_path.unlink()
            except OSError as error:  # noqa: BLE001
                raise SystemExit(f"无法替换旧链接 {link_path}: {error}（请手动删除后重试）")
        if os.name == "nt":
            result = subprocess.run(
                f'cmd /c mklink /J "{link_path}" "{target}"', shell=True,
                capture_output=True, text=True,
            )
            if result.returncode != 0:
                raise SystemExit(f"建立 junction 失败：{(result.stderr or result.stdout).strip()}")
        else:
            os.symlink(target, link_path, target_is_directory=True)
        print(f"      已建立链接：{link_path} -> {target}")

    if not dry_run:
        pkg_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="把临床试验查阅插件一键安装到当前 DSH profile")
    parser.add_argument("--profile-dir", default="", help="DSH profile 目录（默认自动查找 ~/.dsh/profiles/*）")
    parser.add_argument("--python", dest="python_exe", default=sys.executable, help="运行推理的 Python（需 torch/transformers/numpy）")
    parser.add_argument("--skip-model", action="store_true", help="跳过模型检查/下载")
    parser.add_argument("--dry-run", action="store_true", help="只打印计划，不写文件")
    args = parser.parse_args()

    print(f"仓库：{ROOT}")
    print(f"插件：{PLUGIN_DIR}")
    print(f"Python：{args.python_exe}")

    if not (PLUGIN_DIR / "index.js").is_file():
        raise SystemExit(f"找不到 {PLUGIN_DIR / 'index.js'}，请在完整仓库里运行本脚本。")

    # 1. 模型
    if args.skip_model:
        print("[1/4] 跳过模型检查")
    else:
        ensure_model(args.dry_run)

    # 2. Python 依赖
    missing = check_python(args.python_exe)
    if missing:
        req = PLUGIN_DIR / "python" / "requirements.txt"
        print(f"[2/4] {args.python_exe} 缺少依赖：{', '.join(missing)}")
        print(f"      请先安装：\"{args.python_exe}\" -m pip install -r \"{req}\"")
        print("      或用 --python 指定另一个装了 torch/transformers 的 Python。")
        return 2
    print(f"[2/4] Python 依赖 OK：{args.python_exe}")

    # 3. 插件配置
    write_patch(args.python_exe, args.dry_run)

    # 4. DSH profile
    profile = resolve_profile(args.profile_dir or None)
    update_profile(profile, args.dry_run)

    print()
    if args.dry_run:
        print("dry-run 完成，未写入任何文件。")
        return 0
    print("安装完成。请**重启 DSH**（Host 端要注册路由），再刷新页面；")
    print("在「设置 → 插件」里应能看到 @local/clinical-trial-lookup，「查阅」按钮/右侧栏面板即可用。")
    print("若「自动化」不可用，面板会提示当前 DSH 缺少 subagents 服务；「纯模型」不受影响。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
