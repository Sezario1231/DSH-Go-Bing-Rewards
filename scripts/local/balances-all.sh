#!/bin/bash
# 输出所有已配置账号的「最近一次记录余额」JSON，按账号编号索引，与当天是否跑过无关（只读，纯文本解析历史日志）
# 输出：{"1":16794,"2":5428}
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT="$(dirname "$(dirname "$SCRIPT_DIR")")"
LOGDIR="$PROJECT/logs"
ENV="$PROJECT/.env"

python3 - "$LOGDIR" "$ENV" <<'PY'
import sys, os, re, json, glob
logdir, envpath = sys.argv[1], sys.argv[2]

# 账号编号 -> 日志标记（邮箱 @ 前部分）
id2mark = {}
try:
    for line in open(envpath, encoding='utf8'):
        m = re.match(r'\s*(?:#?)\s*ACCOUNT_(\d+)_EMAIL\s*=\s*(.*)$', line)
        if not m: continue
        if m.group(1).startswith('0'): continue
        email = m.group(2).strip().strip('"\'')
        if '@' in email:
            id2mark[m.group(1)] = email.split('@', 1)[0]
except OSError:
    pass

mark2bal = {}
pat = re.compile(r'当前余额=(\d+)|现余额=(\d+)|currentBalance=(\d+)')
acct_pat = re.compile(r'\[(\d{2,})\]|\[(Sezario\d+)\]')
for p in sorted(glob.glob(os.path.join(logdir, 'cron-*.log'))):
    try:
        with open(p, encoding='utf8', errors='replace') as f:
            for line in f:
                if '[RUN-END]' in line: continue
                m = pat.search(line)
                if not m: continue
                a = acct_pat.search(line)
                if not a: continue
                v = next((g for g in m.groups() if g is not None and g != ''), None)
                if v: mark2bal[a.group(1) or a.group(2)] = int(v)
    except OSError:
        pass

out = {}
for idx, mark in id2mark.items():
    if mark in mark2bal:
        out[idx] = mark2bal[mark]
print(json.dumps(out, separators=(',', ':')))
PY
