#!/bin/bash
# 输出当天积分明细 JSON，供 dsh-go 面板插件读取（只读，纯文本解析日志）
# 用法：bash scripts/local/points-json.sh [YYYY-MM-DD]
# 跨零点兼容：若指定日期日志不存在但脚本正在运行，回退读取最近活跃的日志，
# 并在 sourceDate 标注真实日志日期，避免面板误显示「无新增」。
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT="$(dirname "$(dirname "$SCRIPT_DIR")")"
DAY="${1:-$(TZ=Asia/Shanghai date +%F)}"
LOG="$PROJECT/logs/cron-$DAY.log"
AWK="$PROJECT/scripts/local/points-parse.awk"
SOURCE="$DAY"

if [ ! -f "$LOG" ]; then
    # 脚本正在跑且跨零点时，回退到最近修改的日志文件
    if pgrep -f "node ./dist/index.js" >/dev/null 2>&1; then
        LATEST=$(ls -t "$PROJECT"/logs/cron-*.log 2>/dev/null | head -1)
        if [ -n "$LATEST" ] && [ -f "$LATEST" ]; then
            LOG="$LATEST"
            SOURCE="$(basename "$LATEST" .log | sed 's/^cron-//')"
        fi
    fi
fi

if [ ! -f "$LOG" ]; then
    printf '{"date":"%s","sourceDate":"%s","exists":false,"accounts":[]}\n' "$DAY" "$SOURCE"
    exit 0
fi

DATA=$(awk -f "$AWK" "$LOG")
printf '{"date":"%s","sourceDate":"%s","exists":true,"accounts":%s}\n' "$DAY" "$SOURCE" "$DATA"
