// 积分助手：输入框胶囊一键启动 + 全部功能面板实时积分明细（均不经过 AI）
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

export const name = 'local-msr-start'

// 从本插件文件位置推导仓库根目录，避免硬编码绝对路径：
// <repo>/dsh-plugin/local-msr-start/lib/index.js -> repo = 上溯三级
const REPO = dirname(dirname(dirname(dirname(fileURLToPath(import.meta.url)))))
const START_FORCE = join(REPO, 'scripts/local/start-force.sh')
const STOP = join(REPO, 'scripts/local/stop-scheduler.sh')
const POINTS = join(REPO, 'scripts/local/points-json.sh')
const SUMMARY = join(REPO, 'scripts/local/points-summary.sh')
const HEALTH = join(REPO, 'scripts/local/health-json.sh')
const ACCOUNTS = join(REPO, 'scripts/local/accounts-list.sh')
const PARALLEL_SET = join(REPO, 'scripts/local/parallel-set.sh')
const BALANCES = join(REPO, 'scripts/local/balances-all.sh')
const LOGS_TAIL = join(REPO, 'scripts/local/logs-tail.sh')

const STATUS = { done: ['已完成', 'good'], running: ['运行中', 'info'], pending: ['未开始', 'muted'] }
const CAT = { search: '搜索', checkin: '签到', read: '阅读', other: '其他' }

// 流程跑完 ≠ 积分拿全：网络超时会让搜索=0 且报错，但流程仍写 ACCOUNT-END。
// 显示层据此标注「完成·有遗漏」，避免把拿分失败误显示为全部完成。
function accountState(a) {
  const base = STATUS[a.status] || ['—', 'muted']
  const errs = Number(a.errors) || 0
  const search = Number(a.search) || 0
  if (a.status === 'done' && errs > 0 && search === 0) return ['完成·有遗漏', 'warn']
  return base
}

function readHealth() {
  try {
    const out = execFileSync('bash', [HEALTH], {
      encoding: 'utf8', timeout: 10000,
      env: { ...process.env, TZ: 'Asia/Shanghai' },
    })
    return JSON.parse(out.trim())
  } catch {
    return { status: 'unknown', label: '状态未知', tone: 'muted', detail: '健康检测脚本读取失败' }
  }
}

function readAccounts() {
  try {
    const out = execFileSync('bash', [ACCOUNTS], { encoding: 'utf8', timeout: 10000 })
    return JSON.parse(out.trim())
  } catch {
    return []
  }
}

// 所有账号最近一次记录的余额（按账号编号），不受当天是否跑过影响
function readAllBalances() {
  try {
    const out = execFileSync('bash', [BALANCES], { encoding: 'utf8', timeout: 10000 })
    return JSON.parse(out.trim())
  } catch {
    return {}
  }
}

// 最近实时日志（脱敏），供面板「实时日志」分组显示
function readLogs() {
  try {
    const out = execFileSync('bash', [LOGS_TAIL, '30'], {
      encoding: 'utf8', timeout: 10000,
      env: { ...process.env, TZ: 'Asia/Shanghai' },
    })
    return JSON.parse(out.trim())
  } catch {
    return { sourceDate: '', updated: '', lines: [] }
  }
}

function readClusters() {
  try {
    const out = execFileSync(PARALLEL_SET, { encoding: 'utf8', timeout: 10000 })
    const m = /clusters=(\d+)/.exec(out)
    return m ? Number(m[1]) : 1
  } catch {
    return 1
  }
}

function readPoints() {
  try {
    const out = execFileSync('bash', [POINTS], {
      encoding: 'utf8', timeout: 10000,
      env: { ...process.env, TZ: 'Asia/Shanghai' },
    })
    const d = JSON.parse(out.trim())
    const as = d.accounts || []
    const fmt = (n) => (n && n > 0 ? String(n) : '—')
    const nz = (v) => (v ? v : '—')

    const num = (a, k) => (a ? a[k] || 0 : 0)
    const a0 = as[0] || {}, a1 = as[1] || {}
    // 总余额取所有账号「最近一次记录余额」，不因当天没跑就漏掉账号
    const allBal = readAllBalances()
    const totalBal = Object.values(allBal).reduce((t, v) => t + (Number(v) || 0), 0)
    // 今日新增遍历当天所有账号（当天没跑的账号不产生新增）
    const totalToday = as.reduce((t, a) => t + num(a, 'today'), 0)

    // 最近明细表格行
    const rows = []
    for (const a of as) {
      for (const x of (a.detail || [])) {
        rows.push([x.t || '', a.account, CAT[x.cat] || x.cat || '', `+${x.pts}`, String(x.bal)])
      }
    }
    rows.reverse()

    // 近几天 / 月 / 风控汇总
    let dayRows = [], monthRows = [], risk0 = [], risk1 = []
    try {
      const s = JSON.parse(execFileSync('bash', [SUMMARY], {
        encoding: 'utf8', timeout: 10000,
        env: { ...process.env, TZ: 'Asia/Shanghai' },
      }).trim())
      dayRows = (s.days || []).filter((x) => x.delta > 0 || x.errors > 0).map((x) => [
        x.date.slice(5), x.account, `+${x.delta}`, `${x.search}/${x.read}/${x.checkin}`, String(x.errors),
      ]).reverse()
      monthRows = (s.months || []).map((x) => [
        x.month, x.account, `+${x.delta}`, `${x.search}/${x.read}/${x.checkin}`,
      ])
      const rk = (acct) => {
        const ds = (s.days || []).filter((x) => x.account === acct)
        const sum = (k) => ds.reduce((t, x) => t + (x[k] || 0), 0)
        return [
          ['疑似受限', String(sum('restricted'))],
          ['bot 标记', String(sum('bot'))],
          ['活动折叠', String(sum('fold'))],
          ['用户警告', String(sum('warn'))],
          ['登录/验证', String(sum('login'))],
        ]
      }
      risk0 = rk(a0.account)
      risk1 = rk(a1.account)
    } catch { /* 汇总读取失败不影响主面板 */ }

    const kv = (a, idx) => [
      ['当前余额', fmt(allBal[idx] || num(a, 'now'))],
      ['今日新增', fmt(num(a, 'today'))],
      ['搜索得分', fmt(num(a, 'search'))],
      ['阅读得分', fmt(num(a, 'read'))],
      ['签到得分', fmt(num(a, 'checkin'))],
      ['其他得分', fmt(num(a, 'other'))],
      ['错误数', fmt(num(a, 'errors'))],
      ['状态', accountState(a)[0]],
      ['最后活动', nz(a.lastTs)],
    ]

    const h = readHealth()

    // 两账号对比卡（原生 compare 风格）
    const cmpItem = (a, label) => ({
      title: label,
      rows: [
        ['余额', fmt(num(a, 'now'))],
        ['今日', `+${fmt(num(a, 'today'))}`],
        ['搜索', `+${fmt(num(a, 'search'))}`],
        ['阅读', `+${fmt(num(a, 'read'))}`],
        ['签到', `+${fmt(num(a, 'checkin'))}`],
      ],
    })
    const compareItems = [cmpItem(a0, nz(a0.account) || '账号一'), cmpItem(a1, nz(a1.account) || '账号二')]

    // 风控徽标：任一项 >0 显示 warn，否则 good
    const rkBadge = (arr) => {
      const risky = arr.some((row) => Array.isArray(row) && Number(row[1]) > 0)
      return { text: risky ? '有信号（仅记录）' : '正常', tone: risky ? 'warn' : 'good' }
    }

    return {
      date: d.date || '',
      totalToday: fmt(totalToday),
      totalBal: fmt(totalBal),
      a0name: nz(a0.account),
      a1name: nz(a1.account),
      a0kv: kv(a0, '1'),
      a1kv: kv(a1, '2'),
      a0state: accountState(a0)[0],
      a1state: accountState(a1)[0],
      a0tone: accountState(a0)[1],
      a1tone: accountState(a1)[1],
      rows,
      dayRows, monthRows, risk0, risk1,
      health: h,
      healthText: h.label,
      healthTone: h.tone || 'muted',
      healthDetail: h.detail || '',
      compareItems,
      riskBadge0: rkBadge(risk0),
      riskBadge1: rkBadge(risk1),
      accounts: readAccounts(),
      clusters: readClusters(),
      updated: new Date().toLocaleTimeString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' }),
    }
  } catch {
    return { date: '', totalToday: '—', totalBal: '—', a0kv: [], a1kv: [], rows: [],
      healthText: '状态未知', healthTone: 'muted', healthDetail: '健康检测读取失败',
      compareItems: [], riskBadge0: { text: '—', tone: 'muted' }, riskBadge1: { text: '—', tone: 'muted' },
      accounts: [], clusters: 1, updated: '读取失败' }
  }
}

export function apply(ctx) {
  ctx.inject(['dshGo'], (ctx) => {
    ctx.dshGo.on('start-rewards', (scope, event) => {
      const zh = !String(event?.locale || '').startsWith('en')
      try {
        const out = execFileSync('bash', [START_FORCE], {
          encoding: 'utf8', timeout: 15000,
          env: { ...process.env, TZ: 'Asia/Shanghai' },
        })
        if (out.includes('已在运行')) return { toast: zh ? '积分任务已在运行中' : 'Already running' }
        return { toast: zh ? '积分任务已启动' : 'Started' }
      } catch (err) {
        const msg = String(err?.stderr || err?.message || '').slice(0, 60)
        return { toast: zh ? `启动失败：${msg}` : `Failed: ${msg}` }
      }
    })

    ctx.dshGo.on('stop-rewards', (scope, event) => {
      const zh = !String(event?.locale || '').startsWith('en')
      try {
        const out = execFileSync('bash', [STOP], {
          encoding: 'utf8', timeout: 15000,
        })
        return { toast: zh ? `已停止（${(out || '').trim().slice(0, 30)}）` : `Stopped (${(out || '').trim().slice(0, 30)})` }
      } catch (err) {
        const msg = String(err?.stderr || err?.message || '').slice(0, 60)
        return { toast: zh ? `停止失败：${msg}` : `Failed: ${msg}` }
      }
    })

    ctx.dshGo.panel('points-board', {
      view: (scope, caps) => {
        const zh = !String(caps?.locale || '').startsWith('en')
        // 按实际账号数生成抽屉：有几个账号就放几个；label 用静态编号，App 才能正确渲染
        const accts = readAccounts().filter((a) => a.active)
        const drawers = accts.map((a) => ({
          label: `账号${a.index}`,
          children: [
            { type: 'keyValue', items: { $: `data.kv_${a.index}` } },
          ],
        }))
        return {
          v: 2, type: 'stack', title: zh ? '积分明细' : 'Points', accent: 'app',
          style: { card: 'surface', gap: 'M', padding: 'M' },
          children: [
            // 顶部：标题 + 日期
            { type: 'text', text: zh ? 'Bing 积分面板' : 'Bing Rewards', style: { size: 'title', weight: 'bold' } },
            { type: 'text', text: { $: 'data.date' }, style: { size: 'caption' }, tone: 'muted' },

            // 健康卡（tinted，跟随状态色）
            { type: 'stack', style: { card: 'tinted', gap: 'S', padding: 'M' }, children: [
              { type: 'text', text: { $: 'data.healthText' }, style: { size: 'subtitle', weight: 'semibold' } },
              { type: 'text', text: { $: 'data.healthDetail' }, style: { size: 'caption' }, tone: 'muted' },
            ] },

            // 操作按钮
            { type: 'actions', items: [
              { label: zh ? '启动积分' : 'Start', action: 'start', icon: 'play' },
              { label: zh ? '停止' : 'Stop', action: 'stop', icon: 'stop' },
              { label: zh ? '刷新' : 'Refresh', action: 'refresh', icon: 'refresh' },
            ] },

            // 总览
            { type: 'stack', style: { card: 'surface', gap: 'M', padding: 'M', dividers: true }, children: [
              { type: 'metric', label: zh ? '今日新增' : 'Today', value: { $: 'data.totalToday' }, tone: 'good', caption: zh ? '两账号合计' : 'both accounts' },
              { type: 'metric', label: zh ? '总余额' : 'Balance', value: { $: 'data.totalBal' }, caption: zh ? '两账号合计' : 'both accounts' },
            ] },

            // 账号抽屉：有几个账号放几个，点开看明细；展开后不再显示邮箱
            { type: 'accordion', items: drawers },

            // 分组明细
            { type: 'accordion', expanded: true, items: [
              { label: zh ? '最近得分明细' : 'Recent points', children: [
                { type: 'table', columns: [zh ? '时间' : 'Time', zh ? '账号' : 'Account', zh ? '项目' : 'Item', zh ? '得分' : 'Pts', zh ? '余额' : 'Bal'], rows: { $: 'data.rows' } },
              ] },
              { label: zh ? '每日明细' : 'Daily', children: [
                { type: 'table', columns: [zh ? '日期' : 'Date', zh ? '账号' : 'Account', zh ? '新增' : 'Gain', zh ? '搜/读/签' : 'S/R/C', zh ? '错' : 'Err'], rows: { $: 'data.dayRows' } },
                { type: 'text', text: zh ? '分类为日志统计，仅供参考；新增以余额差为准' : 'Categories from logs; gain = balance diff', style: { size: 'caption' }, tone: 'muted' },
              ] },
              { label: zh ? '月度明细' : 'Monthly', children: [
                { type: 'table', columns: [zh ? '月份' : 'Month', zh ? '账号' : 'Account', zh ? '新增' : 'Gain', zh ? '搜/读/签' : 'S/R/C'], rows: { $: 'data.monthRows' } },
              ] },
              { label: zh ? '风控监测' : 'Risk monitor', children: [
                { type: 'row', children: [
                  { type: 'text', text: zh ? '账号一' : 'Account 1', style: { size: 'caption', weight: 'semibold' } },
                  { type: 'text', text: { $: 'data.riskBadge0.text' }, tone: { $: 'data.riskBadge0.tone' }, style: { size: 'caption' } },
                ] },
                { type: 'keyValue', items: { $: 'data.risk0' } },
                { type: 'row', children: [
                  { type: 'text', text: zh ? '账号二' : 'Account 2', style: { size: 'caption', weight: 'semibold' } },
                  { type: 'text', text: { $: 'data.riskBadge1.text' }, tone: { $: 'data.riskBadge1.tone' }, style: { size: 'caption' } },
                ] },
                { type: 'keyValue', items: { $: 'data.risk1' } },
                { type: 'text', text: zh ? '仅记录，不阻断自动运行' : 'Record only; never blocks automation', style: { size: 'caption' }, tone: 'muted' },
              ] },
              { label: zh ? '账号管理' : 'Manage accounts', children: [
                { type: 'keyValue', items: [
                  [zh ? '运行模式' : 'Mode', { $: 'data.modeText' }],
                ] },
                { type: 'table', columns: [zh ? '编号' : 'No.', zh ? '邮箱' : 'Email'], rows: { $: 'data.accountTable' } },
                { type: 'actions', items: [
                  { label: '串行', action: 'set-parallel', args: { n: 1 } },
                  { label: '并行 2', action: 'set-parallel', args: { n: 2 } },
                  { label: '并行 3', action: 'set-parallel', args: { n: 3 } },
                ] },
                { type: 'text', text: zh ? '建议并行不超过 3、账号总数不超过 6' : 'Recommended: parallel ≤ 3, accounts ≤ 6', style: { size: 'caption' }, tone: 'muted' },
              ] },
              { label: zh ? '实时日志' : 'Live log', children: [
                { type: 'text', text: { $: 'data.logMeta' }, style: { size: 'caption' }, tone: 'muted' },
                { type: 'text', text: { $: 'data.logText' }, style: { size: 'caption' } },
                { type: 'actions', items: [
                  { label: zh ? '复制日志' : 'Copy log', action: 'copy-logs', args: { lines: { $: 'data.logLines' } }, icon: 'copy' },
                  { label: zh ? '立即刷新' : 'Refresh', action: 'refresh', icon: 'refresh' },
                ] },
              ] },
              { label: zh ? '运行状态' : 'Status', children: [
                { type: 'text', text: { $: 'data.updated' }, style: { size: 'caption' }, tone: 'muted' },
                { type: 'actions', items: [{ label: zh ? '立即刷新' : 'Refresh', action: 'refresh', icon: 'refresh' }] },
              ] },
            ] },
          ],
        }
      },
      data: (scope, emit, caps) => {
        const tick = () => {
          const d = readPoints()
          // 实时日志（脱敏、每15秒随面板刷新）
          const lg = readLogs()
          d.logText = (lg.lines || []).join('\n') || '暂无日志'
          d.logMeta = `${lg.sourceDate || '—'} · ${lg.updated || ''}`
          d.logLines = lg.lines || []
          d.accountTable = (d.accounts || []).filter((a) => a.active).map((a) => [
            a.index,
            a.email || '—',
          ])
          d.modeText = d.clusters <= 1
            ? '串行（逐个运行）'
            : `并行（最多 ${d.clusters} 个）`
          // 抽屉明细按账号编号绑定：1→首账号，2→次账号，其余暂无日志数据
          for (const a of (d.accounts || [])) {
            d[`kv_${a.index}`] = a.index === '1' ? d.a0kv : a.index === '2' ? d.a1kv : []
          }
          emit(d)
        }
        tick()
        const timer = setInterval(tick, 15000)
        return () => clearInterval(timer)
      },
      actions: {
        refresh: () => ({ refresh: true, toast: '已刷新' }),
        start: () => {
          try {
            const out = execFileSync('bash', [START_FORCE], { encoding: 'utf8', timeout: 15000 })
            return { refresh: true, toast: (out || '').trim().slice(0, 60) || '已启动积分' }
          } catch {
            return { refresh: true, toast: '启动失败，请查看日志' }
          }
        },
        stop: () => {
          try {
            const out = execFileSync('bash', [STOP], { encoding: 'utf8', timeout: 15000 })
            return { refresh: true, toast: (out || '').trim().slice(0, 60) || '已停止' }
          } catch {
            return { refresh: true, toast: '停止失败，请手动检查' }
          }
        },
        'copy-logs': (_scope, event) => {
          const lines = (event?.value?.lines) || []
          const text = Array.isArray(lines) && lines.length ? lines.join('\n') : ''
          if (!text) return { toast: '暂无日志' }
          return { insert: text, toast: '日志已填入输入框，可长按复制' }
        },
        'set-parallel': (_scope, event) => {
          const n = Number(event?.value?.n ?? event?.args?.n ?? 1)
          try {
            execFileSync(PARALLEL_SET, [String(n)], { encoding: 'utf8', timeout: 10000 })
            return { refresh: true, toast: `已切换为${n <= 1 ? '串行' : '并行 ' + n}` }
          } catch (err) {
            return { toast: `切换失败：${String(err?.stderr || err?.message || '').slice(0, 40)}` }
          }
        },
      },
    })
  })
}
