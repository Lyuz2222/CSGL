"""删除仓库根目录的旧 frontend/，前端唯一真相源是 backend/web/。"""

from __future__ import annotations

import argparse
import shutil
from pathlib import Path

_ROOT = Path(__file__).resolve().parent.parent


def main() -> int:
    """执行清理并返回进程退出码。"""
    parser = argparse.ArgumentParser(description="清理仓库根目录的旧 frontend/")
    parser.add_argument("--dry-run", action="store_true", help="只显示将删除的路径")
    args = parser.parse_args()

    target = _ROOT / "frontend"
    if not target.exists() and not target.is_symlink():
        print(f"未发现 {target}，无需清理。")
        return 0
    if args.dry_run:
        print(f"[dry-run] 将删除 {target}")
        return 0
    if target.is_symlink():
        target.unlink()
    else:
        shutil.rmtree(target)
    print(f"已删除 {target}；前端唯一真相源为 backend/web/。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
