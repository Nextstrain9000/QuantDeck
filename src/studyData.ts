import { fiscalKey } from '../shared/proof.mjs'
import type { Positions } from './Positions'
import { api } from './data'
import type { Dossier } from './Insights'
import { evaluateCase } from '../shared/evidence.mjs'
type Row = {
  date: string
  start: string
  end: string
  openClose: number
  endClose: number
  roi: number
  dd: number
  benchmark: number | null
  interrupted: boolean
}
type Results = {
  n: number
  wins: number
  positive: number | null
  median: number | null
  mean: number | null
  p25: number | null
  p75: number | null
  worst: number | null
  maxDrawdown: number | null
  paired: number
  beat: number | null
  excess: number | null
  benchmark: number | null
  interruptions: number
}
type WindowStats = {
  h: number
  status: string
  all: Results
  early: Results
  later: Results
  base: Results
  skipped: number
  events: Row[]
}
type Risk = {
  asset: number
  benchmark: number
  excess: number
  start: string
  end: string
  n: number
  beta: number | null
  correlation: number | null
  trackingError: number | null
  ir: number | null
  downExcess: number | null
  downDays: number
  maxDD: number
  benchmarkDD: number
}
export type Review = {
  waiting?: import('./decisionData').Paired | null
  first: string
  last: string
  split: string
  n: number
  label: string
  source: string
  reference: string | null
  benchmarkSource: string | null
  risk: Risk | null
  teamRisk: Risk | null
  windows: WindowStats[]
  entry: WindowStats[]
  add: WindowStats[]
}
export type Filing = {
  url: string
  date: string
  title: string
  check: {
    profitPage: number
    totalPage?: number
    debtRestructuring?: number
    discrepancies?: { field: string; filing: number; feed: number }[]
  } | null
}
type Archive = {
  profitable: number
  profitPeriods: number
  positiveFCF: number
  fcfPeriods: number
  typicalROE: number | null
  series: {
    period: string
    revenue: number | null
    profit: number | null
    adjusted: number | null
    free: number | null
    roe: number | null
  }[]
}
export type ProfitProof = {
  state: 'verified' | 'partial' | 'disputed' | 'later'
  matched: number
  totals: { profit: number; adjusted: number } | null
  rows: {
    period: string
    date?: string
    label: string
    sign: number
    state: string
    page?: number
    url?: string
    profit: number | null
    adjusted: number | null
    differences: { field: string; filing: number; feed: number }[]
  }[]
}
export type Study = {
  proof?: ProfitProof | null
  fiscalKey?: string
  conditions?: Record<import('./decisionData').EvidenceRule, import('./decisionData').PinView>
  strategy?: import('./decisionData').StrategyCheck | null
  lens?: import('./decisionData').Lens | null
  style?: import('./decisionData').Style | null
  positions?: Positions | null
  archive?: Archive | null
  symbol: string
  date: string
  report?: string
  review: Review | null
  filing: Filing | null
  outline: {
    headline: string
    supporting: string[]
    opposing: string[]
    next: string[]
    caveats: string[]
  }
  partial?: boolean
}
const cache = new Map<string, { time: number; value: Promise<Study> }>()
export async function readStudy(d: Dossier) {
  const key = [d.symbol, d.timing.date, d.timing.state, d.reports[0]?.period, fiscalKey(d.reports)].join(
    '/',
  )
  const saved = cache.get(key)
  if (saved && Date.now() - saved.time < 180000) return saved.value
  const value = api<Study>('study/' + encodeURIComponent(d.symbol))
    .then((study) => {
      if (
        study.symbol !== d.symbol ||
        study.date !== d.timing.date ||
        study.report !== d.reports[0]?.period ||
        (study.fiscalKey != null && study.fiscalKey !== fiscalKey(d.reports))
      )
        throw Error('资料日期发生变化，请重新打开标的')
      return study
    })
    .catch((e) => {
      cache.delete(key)
      throw e
    })
  if (cache.size >= 28) cache.delete(cache.keys().next().value!)
  cache.set(key, { value, time: Date.now() })
  return value
}
export function partialStudy(d: Dossier): Study {
  return {
    symbol: d.symbol,
    date: d.timing.date,
    review: null,
    filing: null,
    outline: evaluateCase(d),
    partial: true,
  }
}
