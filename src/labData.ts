import { fmt, signed, csv } from './data'
import { alternatives } from '../shared/lab/protocol.mjs'
export type Key = keyof typeof alternatives
export type Span = 'check' | 'early' | 'all'
export type Stats = {
  total: number
  annual: number
  drawdown: number
  peak: string
  trough: string
  volatility: number
  sharpe: number | null
  information: number | null
  positive: number
  win: number
  turnover: number
  buy: number
  sell: number
  cost: number
  blocked: number
  retried: number
  quotedGaps: number
  maxGap: number
  converted: number
  first: string
  last: string
  count: number
}
export type PeerReturns = Record<Key, number>
type Interval = [number, number] | null
export type Period = {
  signalDate: string
  cut: string
  start: string
  stop: string
  quality: Quality
  regime: string
  gains: PeerReturns
  turnover: number
  cost: number
  idle: number
  blocked: number
  stale: number
  buy: number
  sell: number
}
type Quality = {
  prices: number
  valuation: number
  eligible: number
  chosen: number
  total: number
  groups: number
  pass: boolean
}
export type Section = {
  stats: Record<Key, Stats>
  checks: {
    ci: Interval
    bad: number
    failures: string[]
    lowestPrice: number
    lowestValuation: number
    meanExcess: number
    medianExcess: number
    worst: string
    best: string
  }
  curve: { date: string; gains: PeerReturns }[]
  diagnostic: Record<string, { ic: number; win: number; interval: Interval; n: number }>
  buckets: number[]
  sensitivity: { min: number; max: number; lostEdge: number; bestRemoved: string }
  rolling: { count: number; worst: number; best: number; win: number } | null
  regimes: Record<string, { n: number; mean: number; win: number; interval: Interval }>
  attribution: { selection: number; allocation: number; costs: number }
  years: { year: string; n: number; gains: PeerReturns }[]
}
export type Lab = {
  verification?: {
    version: number
    run: string
    asOf: string
    months: number
    observed: number
    eligible: number
    waitingMonths: number
    pairs: number
    skipped: number
    entry: number
    add: number
    checkId: string
    result: string
  } | null
  waiting?: import('./WaitingTest').WaitingReport
  protocol: { id: string; hypothesis: string }
  origin: 'local' | 'reference'
  stale: boolean
  run: string
  asOf: string
  created: string
  verdict: { state: string; summary: string; tests: { key: string; label: string; pass: boolean }[] }
  levels: { equal: number | null; tracker: number | null }
  dates: string[]
  versions: { run: string; asOf: string; created: string }[]
  reference?: { run: string; asOf: string }
  source: {
    codes: number
    objects: number
    quoted: number
    sourceCounts: Record<string, number>
    conflicts: object[]
    largeMoves: object[]
    months: number
    original: string
    official: string
    rebalances: number
    styleError?: string
    conversions: { date: string; from: string; to: string; ratio: number }[]
    blockages: { date: string; symbol: string; side: string; why: string }[]
  }
  periods: Period[]
} & Record<Span, Section>
export type Job = {
  busy: boolean
  done: number
  total: number
  phase: string
  subject?: string
  error?: string
  result?: string
  finished?: number
}
export type Row = {
  symbol: string
  name: string
  group?: string
  score?: number
  rank?: number
  styleRank?: number
  selected: boolean
  limited?: boolean
  block?: string
  veto?: string
  fit?: number
  peer?: string
  cutoff?: number
  close: number | null
  hasPrice: boolean
  industry?: string
  pe?: number
  pb?: number
  pcf?: number
  cashNeutral?: boolean
  conversion?: number | null
  profitability?: number
  momentum?: number
  downside?: number
  factors?: { quality: number; momentum: number; value: number; safety: number }
  outcome?: number | null
  held?: number
  contribution?: number
}
export type Slice = {
  date: string
  cut: string
  entry: string | null
  stop?: string
  preview: boolean
  quality: Quality
  rows: Row[]
  missed: string[]
  cost?: number
  turnover?: number
  net?: number
  equal?: number
  run: string
  blocked?: { symbol: string; side: string; why: string; weight: number }[]
  groups: { group: string; selected: number; count: number; momentum: number | null }[]
}
export const pc = (v?: number | null, places = 2) => (v == null ? '—' : fmt(100 * v, places) + '%')
export const gain = (v?: number | null) => (v == null ? '—' : signed(100 * v) + '%')
export const points = (v?: number | null, n = 2) => (v == null ? '—' : signed(v * 100, n) + ' 个百分点')
export const short = (v?: number | null, n = 2) => (v == null ? '—' : signed(v * 100, n))
export const describe = (r: Row) =>
  r.block || r.veto || (r.selected ? '样本内' : r.limited ? '风格限额' : '未入选')
export const spans: { key: Span; name: string }[] = [
  { key: 'check', name: '留后检验' },
  { key: 'early', name: '前期' },
  { key: 'all', name: '全期' },
]
export function exportPeriods(lab: Lab) {
  const ids = Object.keys(alternatives) as Key[]
  csv('QuantDeck-' + lab.protocol.id + '-' + lab.asOf + '-逐月验证', [
    [
      '规则',
      '版本',
      '信号日',
      '估值日',
      '起点',
      '终点',
      '检验段',
      '预先观察环境',
      '有效报价比例',
      '估值核对比例',
      '参与评分数',
      '单边换手',
      '费用占初始权重',
      '未成交数',
      ...ids.map((k) => alternatives[k] + '回报率（小数）'),
    ],
    ...lab.periods.map((p) => [
      lab.protocol.id,
      lab.run,
      p.signalDate,
      p.cut,
      p.start,
      p.stop,
      p.start >= lab.check.stats.primary.first ? '留后' : '前期',
      p.regime,
      p.quality.prices,
      p.quality.valuation,
      p.quality.eligible,
      p.turnover,
      p.cost,
      p.blocked,
      ...ids.map((k) => p.gains[k]),
    ]),
  ])
}
export function exportRows(s: Slice) {
  csv('QuantDeck-' + s.date + '-选股依据', [
    [
      '研究版本',
      '信号日',
      '估值日',
      '起点',
      '终点',
      '标的',
      '名称',
      '风格',
      '相关系数',
      '排名',
      '得分（0 至 1）',
      '筛选结果',
      '市盈率',
      '市净率',
      '市现率',
      '盈利能力近似值',
      '现金转化近似值',
      '跳过近月的动量',
      '年化下行波动',
      '质量',
      '动量',
      '价值',
      '稳健',
      '后一期毛回报',
      '期初权重',
      '收益贡献（扣费前）',
    ],
    ...s.rows.map((r) => [
      s.run,
      s.date,
      s.cut,
      s.entry,
      s.stop,
      r.symbol,
      r.name,
      r.group,
      r.fit,
      r.rank,
      r.score,
      describe(r),
      r.pe,
      r.pb,
      r.pcf,
      r.profitability,
      r.conversion,
      r.momentum,
      r.downside,
      r.factors?.quality,
      r.factors?.momentum,
      r.factors?.value,
      r.factors?.safety,
      r.outcome,
      r.held,
      r.contribution,
    ]),
  ])
}
