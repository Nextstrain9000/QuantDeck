import { stats, sum } from '../shared/engine.mjs'
import { ticker } from '../shared/symbol.mjs'
export type Bar = {
  date: string
  price: number
  nav?: number
  seven?: number
  change?: number
  open?: number
  high?: number
  low?: number
  volume?: number
}
export type Quote = {
  name: string
  symbol: string
  price: number
  prev?: number
  open?: number
  high?: number
  low?: number
  change: number
  source: string
  asOf: string
  currency: string
  cash?: boolean
}
export type Quotes = Record<string, Quote>
export type Series = Record<string, Bar[]>
export type Article = { title: string; source: string; time: number; url: string; intro: string }
export type Position = { symbol: string; cost: number; qty: number; category: string }
export type Row = Position & { name: string; price: number; prev: number; asOf: string }
export type Config = {
  kind: string
  fast: number
  slow: number
  capital: number
  allocation: number
  fee: number
  stop: number
  days: number
}
export type Trade = {
  action: string
  date: string
  price: number
  qty: number
  fee: number
  pnl?: number
}
export type Job = {
  symbol: string
  id: string
  config: Config
  enabled: boolean
  created: number
  book: { cash: number; qty: number; trades: Trade[]; value: number; date: string; action: string }
  error?: string
}
export type Workspace = {
  watch: string[]
  positions: Position[]
  cash: number
  demo: boolean
  webhook: boolean
  serverAI: boolean
  feeds: { name: string; url: string; enabled: boolean }[]
  alerts: {
    id: string
    symbol: string
    threshold: number
    op: string
    enabled: boolean
    hit: boolean
    last?: number
    error?: string
    asOf?: string
  }[]
  jobs: Job[]
  events: { id: string; title: string; body: string; read: boolean; delivery?: string; time: number }[]
  checked: number | null
}
export type Fund = {
  code: string
  name: string
  type: string
  company: string
  cash: boolean
  manager: string
  established: string
  benchmark: string
  management: string
  trust: string
  tags: string
  dailyLimit: number | null
  scale: number
  scaleDate: string
  bars: Bar[]
  updated: string
}
export type AI = { protocol: string; model: string; key: string; endpoint: string }
export type TMsg = { role: string; text: string }
export const fmt = (n: number | null | undefined, d = 2) =>
  n == null || !Number.isFinite(n)
    ? '—'
    : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
export const signed = (n: number | null | undefined, d = 2) =>
  n == null || !Number.isFinite(n) ? '—' : (n > 0 ? '+' : '') + fmt(n, d)
export const pct = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : signed(n) + '%'
export const color = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '')
export const time = (v: number) =>
  new Date(v).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
export const stamp = (v: number) =>
  new Date(v).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }) + ' ' + time(v)
export const price = (q?: Quote) =>
  q?.cash ? '货币基金' : fmt(q?.price, q?.symbol.startsWith('f') ? 4 : q?.price && q.price < 10 ? 3 : 2)
export const err = (e: unknown) => (e instanceof Error ? e.message : '服务暂不可用')
export const changeSeries = (xs: number[]) => xs.map((x) => (xs[0] ? (x / xs[0] - 1) * 100 : 0))
export const nameOf = (s: string, q: Quotes) => q[s]?.name || ticker(s)
export const symbols: { [key: string]: string } = {
  贵州茅台: 'sh600519',
  宁德时代: 'sz300750',
  腾讯控股: 'hk00700',
  苹果: 'usAAPL',
  英伟达: 'usNVDA',
  比亚迪: 'sz002594',
  招商银行: 'sh600036',
  中国平安: 'sh601318',
  沪深300: 'sh000300',
  沪深300ETF: 'sh510300',
  上证指数: 'sh000001',
  深证成指: 'sz399001',
  创业板指: 'sz399006',
  五粮液: 'sz000858',
  易方达消费行业: 'f110022',
  华夏成长: 'f000001',
  余额宝: 'f000198',
  易方达蓝筹精选: 'f005827',
  中欧医疗健康: 'f003095',
  纳斯达克100ETF: 'sh513100',
  白酒指数: 'f161725',
}
export const presets = {
  chat: 'https://api.openai.com/v1/chat/completions',
  responses: 'https://api.openai.com/v1/responses',
  messages: 'https://api.anthropic.com/v1/messages',
  ollama: 'http://127.0.0.1:11434/api/chat',
  server: '',
}
export async function api<T>(path: string, data?: unknown): Promise<T> {
  const key = sessionStorage.getItem('access')
  const res = await fetch('/api/' + path, {
    method: data ? 'POST' : 'GET',
    headers: {
      'X-QuantDeck': '1',
      ...(key ? { Authorization: 'Bearer ' + encodeURIComponent(key) } : {}),
      ...(data ? { 'Content-Type': 'application/json' } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  })
  if (res.status === 401 || res.status === 429) window.dispatchEvent(new Event('locked'))
  if (!res.headers.get('content-type')?.includes('application/json'))
    throw Error('服务无法访问，请检查本地服务')
  const json = await res.json()
  if (!res.ok) throw Error(json.error || '网络异常')
  return json
}
export function csv(file: string, rows: (string | number | undefined | null)[][]) {
  const txt = rows
    .map((row) =>
      row
        .map((v) => {
          const t = String(v ?? '')
          return (
            '"' +
            (typeof v === 'string' && /^[\s]*[=@+\-]/.test(t) ? "'" : '') +
            t.replaceAll('"', '""') +
            '"'
          )
        })
        .join(','),
    )
    .join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\ufeff' + txt], { type: 'text/csv;charset=utf-8;' }))
  a.download = file + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 500)
}
const sample: Row[] = [
  ['sh600519', '贵州茅台', '股票', 200, 1340, 1560, 1544],
  ['sz300750', '宁德时代', '股票', 600, 181.2, 212.4, 216.6],
  ['sh600036', '招商银行', '股票', 3000, 32.4, 38.32, 37.86],
  ['sh510300', '沪深300ETF', '场内基金', 50000, 3.72, 4.315, 4.29],
  ['sh513100', '纳指ETF', '场内基金', 50000, 1.37, 1.594, 1.571],
  ['f110022', '易方达消费行业股票A', '场外基金', 40000, 2.85, 3.151, 3.139],
  ['f005827', '易方达蓝筹精选混合', '场外基金', 50000, 1.456, 1.523, 1.54],
  ['f000171', '易方达裕丰回报债券A', '场外基金', 32000, 1.33, 1.496, 1.493],
].map(([symbol, name, category, qty, cost, price, prev]) => ({
  symbol: String(symbol),
  name: String(name),
  category: String(category),
  qty: +qty,
  cost: +cost,
  price: +price,
  prev: +prev,
  asOf: '模拟数据',
}))
const cashDemo = 98626.36
const day = (date: Date) => date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })
function sampleDates() {
  const out = []
  const t = new Date()
  while (out.length < 253) {
    if (t.getDay() !== 6 && t.getDay() !== 0) out.unshift(day(t))
    t.setDate(t.getDate() - 1)
  }
  return out
}
export function wave(anchors: number[], count: number, noise: number, seed: number) {
  const random = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  let walk = 0
  return Array.from({ length: count }, (_, i) => {
    const t = (i / (count - 1)) * (anchors.length - 1),
      k = Math.floor(t)
    walk = walk * 0.55 + (random() - 0.5) * noise
    return i === 0
      ? anchors[0]
      : i === count - 1
        ? anchors.at(-1)!
        : anchors[k] + (anchors[k + 1] - anchors[k]) * (t - k) + walk
  })
}
export const palette = ['#386cff', '#8b68f7', '#28b6d5', '#ffb44c', '#f483aa', '#7c94b0']
export function portfolio(db: Workspace, quotes: Quotes, series: Series) {
  const rows = db.demo
    ? sample
    : db.positions.map((p) => ({
        ...p,
        name: quotes[p.symbol]?.name || ticker(p.symbol),
        price: quotes[p.symbol]?.price ?? NaN,
        prev:
          quotes[p.symbol]?.prev ??
          (quotes[p.symbol]?.price ?? NaN) / (1 + quotes[p.symbol]?.change / 100),
        asOf: quotes[p.symbol]?.asOf,
      }))
  const cash = db.demo ? cashDemo : db.cash
  const asset = cash + sum(rows.map((p) => p.price * p.qty)),
    cost = cash + sum(rows.map((p) => p.cost * p.qty))
  const profit = asset - cost,
    roi = cost ? (profit / cost) * 100 : 0
  const daily = sum(rows.map((p) => (p.price - p.prev) * p.qty))
  const groups: Record<string, number> = {}
  rows.forEach((r) => {
    groups[r.category] = (groups[r.category] ?? 0) + r.qty * r.price
  })
  if (cash) groups['现金'] = cash
  const alloc = Object.entries(groups)
    .sort((a, b) => b[1] - a[1])
    .map(([name, val], i) => ({ name, val, pct: (val / asset) * 100, c: palette[i] }))
  let dates: string[] = [],
    values: number[] = [],
    base: number[] = []
  if (db.demo) {
    dates = sampleDates()
    const a = wave(
      [
        0, 2, 1, 3, 1, -3, -1, 1, 3, 2, 5, 4, 6, 4, 1, 3, 2, 4, 3, 5, 7, 5, 6, 3, 1, 2.4, 4.9, 3.6, 6, 9,
        8, 10.5, 7.8, 6.6, 8.7, 10.4, 9.5, 10, 13, 12, 15, 17, 16, 18, 15.6, 14.4, 16.5, 16, 19.2, 20.4,
      ],
      253,
      2.2,
      707,
    )
    values = a.map((v) => cost * (1 + (v / 100) * (roi / 20.4)))
    values[251] = asset - daily
    values[252] = asset
    base = wave(
      [
        0, 2, -1, 1, -4, -2, -1, 2, 0, -2, 0, 1, -1, -2, 0, 1.2, 2, 1, 3.4, 2.6, 2, 3, 1.2, 2, 4.4, 5.3,
        4.3, 5, 3.6, 4.7, 5.8,
      ],
      253,
      1.2,
      57,
    ).map((v) => 100 + v)
  } else if (rows.length && rows.every((r) => series[r.symbol]?.length)) {
    const lists = rows.map((r) => series[r.symbol])
    const maps = lists.map((list) => new Map(list.map((b) => [b.date, b.price])))
    const bench = new Map((series.sh000300 ?? []).map((b) => [b.date, b.price]))
    dates = lists[0]
      .map((b) => b.date)
      .filter((t) => maps.every((m) => m.has(t)) && (!bench.size || bench.has(t)))
      .slice(-253)
    values = dates.map(
      (d) =>
        cash +
        sum(
          rows.map(
            (p, i) =>
              (p.qty * (lists[i].at(-1)!.nav ?? lists[i].at(-1)!.price) * maps[i].get(d)!) /
              lists[i].at(-1)!.price,
          ),
        ),
    )
    if (bench.size) base = dates.map((d) => bench.get(d)!)
  }
  return {
    rows,
    cash,
    asset,
    cost,
    daily,
    profit,
    roi,
    alloc,
    dates,
    values,
    base,
    metrics: stats(values),
    dailyPct: asset - daily ? (100 * daily) / (asset - daily) : 0,
  }
}
export type Portfolio = ReturnType<typeof portfolio>
