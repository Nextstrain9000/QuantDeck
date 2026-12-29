import type { facts } from '../shared/review.mjs'
import { ticker } from '../shared/symbol.mjs'
export type Bar = {
  source?: string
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
  pe?: number | null
  pb?: number | null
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
export type Workspace = {
  watch: string[]
  desktop?: {
    mode: 'off' | 'private' | 'full'
    available: boolean
    platform: string
    last?: { state: 'shown' | 'failed' | 'requested'; at: number } | null
  }
  pins: import('./decisionData').Pin[]
  daily: boolean
  lastDaily?: string
  automatedAI: boolean
  autoDeviceId?: string
  device?: { model?: string; host?: string; id?: string; blocked?: boolean }
  smart: {
    id: string
    symbol: string
    name: string
    enabled: boolean
    checked: number
    error?: string
    snapshot?: ReturnType<typeof facts>
    evidence?: ReturnType<typeof import('../shared/decision-watch.mjs').evidencePoint>
    review?: {
      created: string
      start?: string
      reference?: { name: string }
      warning?: string
      origin: ReturnType<typeof facts>
      observations: number
      criteria: string[]
      changes: { date: string; items: string[]; at: number }[]
      results: {
        h: number
        end: string
        comparison: number | null
        excess: number | null
        roi: number
        dd: number
        elapsed: boolean
        source: string
      }[]
    }
  }[]
  subscriptions: {
    id: string
    title: string
    enabled: boolean
    scanned: number
    status?: string
    members: { name: string; symbol: string; score: number; date: string }[]
  }[]
  webhook: boolean
  serverAI: boolean
  serverModel?: string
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

  events: {
    id: string
    title: string
    body: string
    read: boolean
    evidence?: { symbol?: string }
    analysis?: string
    delivery?: string
    time: number
  }[]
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
export type AI = {
  protocol: string
  model: string
  key: string
  endpoint: string
  selection?: string
  stream?: boolean
  deviceId?: string
  temporaryKey?: boolean
}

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
export async function request(path: string, data?: unknown, signal?: AbortSignal) {
  const key = sessionStorage.getItem('access')
  const res = await fetch('/api/' + path, {
    signal,
    method: data ? 'POST' : 'GET',
    headers: {
      'X-QuantDeck': '1',
      ...(key ? { Authorization: 'Bearer ' + encodeURIComponent(key) } : {}),
      ...(data ? { 'Content-Type': 'application/json' } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  })
  if (res.status === 401 || res.status === 429) window.dispatchEvent(new Event('locked'))
  return res
}
export async function api<T>(path: string, data?: unknown): Promise<T> {
  const res = await request(path, data)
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
