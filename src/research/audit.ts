import { worstPeriod } from '../../shared/factors.mjs'
type Period = {
  n: number
  paired: number
  topN: number
  topPaired: number
  ic: number | null
  top: number | null
  bottom: number | null
  mean: number | null
  edge: number | null
  spread: number | null
}
type Slice = {
  n: number
  meanIC: number | null
  positive: number
  edgeN: number
  beat: number
  edge: number | null
  worst: number | null
}
export type Sample = Period & { date: string; start: string; end: string }
type StabilityStats = {
  worstOffset?: number
  worstPeriod?: ReturnType<typeof worstPeriod>
  medianEdge?: number | null
  schedules: number
  range: number[] | null
  edgeRange: number[] | null
  medianIC: number | null
  positive: number
  verdict: string
}
type Style = {
  robustness?: StabilityStats
  shifts?: (Slice & { offset: number })[]
  all: Slice
  early: Slice
  recent: Slice
  note: string
  rows: Sample[]
}
export type Audit = {
  history?: {
    sources?: Record<string, number>
    from: string
    to: string
    size: number
    skipped: number
    factors: (Slice & { name: string })[]
    styles: Record<string, Style>
  }
  snapshot: {
    started: string
    warning?: string
    day?: string
    count?: number
    observed?: number
    cohorts: { day: string; start: string; end: string; byMode: Record<string, Period> }[]
  }
}
export type Stability = {
  ranks: Record<string, number>
  scores: Record<string, number>
  top: number
  total: number
}
export function auditBrief(audit: Audit | undefined, mode: string) {
  const item = audit?.history?.styles[mode]
  const snap = audit?.snapshot
  const last = snap?.cohorts.at(-1)
  return {
    limits:
      '风格名次在同一完整候选池中重排，top 是不同权重下进入前 20% 的次数。分项 points 表示较中性 50 分的加减分。高分和择时分开。',
    priceOnly: item
      ? {
          mode,
          from: audit?.history?.from,
          to: audit?.history?.to,
          ...item.all,
          defaultWorst: worstPeriod(item.rows),
          earlierIC: item.early.meanIC,
          recentIC: item.recent.meanIC,
          note: item.note,
          offsets: item.robustness,
          method:
            '现有成分，过去 63 个间隔的五个价格指标，次日收盘起算 20 日。meanIC 是逐期排名相关的均值，edge 是前 20% 对同期全样本平均收益差的中位数，单位为百分点。defaultWorst 只含最早起点。offsets 中的 worstPeriod 是全部有效起点的最差时期，优先列出此反例。不同起点间存在重合。非完整模型，有幸存偏差。',
        }
      : null,
    forward: last
      ? {
          ...last.byMode[mode],
          day: last.day,
          start: last.start,
          end: last.end,
          method: '实时留存的近一年评分，不含页面筛选与行业轮选。一次记录不支持外推。',
        }
      : null,
  }
}
