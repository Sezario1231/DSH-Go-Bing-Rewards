#!/bin/bash
# 输出最近的实时日志（JSON），供 dsh-go 面板「实时日志」分组读取。
# 只读、脱敏：过滤设备指纹噪声行、去 ANSI 色码、敏感值打码、每行截断。
# 用法：bash scripts/local/logs-tail.sh [行数，默认30]
export TZ="Asia/Shanghai"
PROJECT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
N="${1:-30}"
case "$N" in ''|*[!0-9]*) N=30;; esac
[ "$N" -gt 80 ] && N=80

DAY="$(date +%F)"
LOG="$PROJECT/logs/cron-$DAY.log"
# 当天日志不存在但脚本在跑时，回退到最近活跃的日志（跨零点兼容）
if [ ! -f "$LOG" ]; then
    if pgrep -f "node ./dist/index.js" >/dev/null 2>&1; then
        LATEST=$(ls -t "$PROJECT"/logs/cron-*.log 2>/dev/null | head -1)
        [ -n "$LATEST" ] && [ -f "$LATEST" ] && LOG="$LATEST"
    fi
fi

SOURCE=""
[ -f "$LOG" ] && SOURCE="$(basename "$LOG" .log | sed 's/^cron-//')"

LINES='[]'
if [ -f "$LOG" ]; then
  LINES=$(tail -n "$N" "$LOG" \
    | sed 's/\x1b\[[0-9;]*m//g' \
    | grep -v 'BROWSER-FINGERPRINT' \
    | grep -viE 'cookie值|token值|authorization:|bearer [a-z0-9]|set-cookie:' \
    | awk '{
        line=$0
        gsub(/\\n/," ",line)
        if (length(line)>150) line=substr(line,1,150)"…"
        gsub(/\\/,"\\\\",line); gsub(/"/,"\\\"",line)
        printf "%s\"%s\"", (NR>1?",":""), line
      }' | sed 's/^/[/;s/$/]/')
  [ -z "$LINES" ] && LINES='[]'
fi

printf '{"sourceDate":"%s","updated":"%s","lines":%s}\n' \
  "$SOURCE" "$(date '+%H:%M:%S')" "$LINES"
