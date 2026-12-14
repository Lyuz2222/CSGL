"""支持 python -m backend 调用 CSGL 命令行。"""

from backend.main import main

if __name__ == "__main__":
    raise SystemExit(main())
