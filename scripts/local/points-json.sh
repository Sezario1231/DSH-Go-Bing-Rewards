#!/bin/bash
# 输出积分明细 JSON，供 dsh-go 面板插件读取（只读，纯文本解析日志）
# 用法：bash scripts/local/points-json.sh [YYYY-MM-DD]
# 自动模式（不带参数）取「最近一轮有积分产出的日志」为数据源：
#   按修改时间倒序，选第一个解析后存在 today>0 账号的日志；
#   若所有日志都暂无积分产出，退回最近修改的日志。
#   跨零点时新一轮日志可能暂时 0 分，这样面板不会被 0 卡住，而是显示最近有分的那轮。
#   数据源日期写入 sourceDate，供上层识别。
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT="$(dirname "$(dirname "$SCRIPT_DIR")")"
AWK="$PROJECT/scripts/local/points-parse.awk"
DAY="${1:-$(TZ=Asia/Shanghai date +%F)}"
DATA=""

if [ -n "$1" ]; then
    # 显式指定日期：严格按日期取，不做轮次回退
    LOG="$PROJECT/logs/cron-$1.log"
else
    LOG=""
    for candidate in $(ls -t "$PROJECT"/logs/cron-*.log 2>/dev/null); do
        [ -f "$candidate" ] || continue
        cdata=$(awk -f "$AWK" "$candidate" 2>/dev/null)
        if printf '%s' "$cdata" | grep -qE '"today":[1-9][0-9]*'; then
            LOG="$candidate"
            DATA="$cdata"
            break
        fi
    done
    if [ -z "$LOG" ]; then
        LOG=$(ls -t "$PROJECT"/logs/cron-*.log 2>/dev/null | head -1)
    fi
fi

if [ ! -f "$LOG" ]; then
    printf '{"date":"%s","sourceDate":"","exists":false,"accounts":[]}\n' "$DAY"
    exit 0
fi

SOURCE="$(basename "$LOG" .log | sed 's/^cron-//')"
[ -z "$DATA" ] && DATA=$(awk -f "$AWK" "$LOG" 2>/dev/null)
printf '{"date":"%s","sourceDate":"%s","exists":true,"accounts":%s}\n' "$DAY" "$SOURCE" "$DATA"
