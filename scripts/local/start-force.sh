#!/bin/bash
# 强制启动今日任务：清除「今日已完成」标记后再启动，用于补跑漏掉的活动。
# 面板的「启动积分」按钮调用本脚本，保证用户主动点启动时不会被去重跳过。
# 自动调度（cron）仍走 start.sh 保留去重，避免重复运行。
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT="$(dirname "$(dirname "$SCRIPT_DIR")")"
STATE="$PROJECT/logs/last-success.txt"

cd "$PROJECT" || exit 1

# 只清除「今天」的完成标记；若内容不是今天则原样保留（避免误删历史）
TODAY="$(TZ=Asia/Shanghai date +%F)"
if [ -f "$STATE" ] && [ "$(tr -d '[:space:]' < "$STATE")" = "$TODAY" ]; then
    rm -f "$STATE"
    echo "已清除今日完成标记，将强制补跑。"
fi

exec bash scripts/local/start.sh
