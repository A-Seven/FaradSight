#!/bin/sh
# FaradSight 启动器（bash / WSL / macOS）
cd "$(dirname "$0")" || exit 1
exec python3 start.py "$@"
