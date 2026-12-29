import type { marketAnchor } from '../shared/entry-window.mjs'
import type { waitingStudy } from '../shared/waiting.mjs'
export type PriceAnchor = ReturnType<typeof marketAnchor>
export type EvidenceRule = 'entry' | 'add'
export type Paired = NonNullable<ReturnType<typeof waitingStudy>>
export type PinView = {
  mode: EvidenceRule
  rule: string
  limit: number | null
  date: string
  raw: number | null
  unit: string
  state: string
  label: string
  atLimit: boolean
  shape: boolean
  trend: boolean
  above: boolean
  issues: string[]
  notes: string[]
  next?: string
  fail?: string
  report?: string
  team?: string
  access?: string
  blockedByLimit?: boolean
  wait?: { verdict: string }
  window?: {
    possible: boolean
    low: number
    high: number
    fromPct: number
    toPct: number
    driver: string
    cap: string
    reason?: string
  } | null
}
type PathStats = { start: string | null; roi: number; dd: number }
export type CapInput = {
  years: number
  hurdle: number
  growth: number
  exit: 'low' | 'median'
  buffer: number
}
export type Cap = NonNullable<ReturnType<typeof import('../shared/expectations.mjs').observationCap>>
export type Proposal = { conditions: CapInput; cap: Cap }
export type Pin = {
  scenario?: Cap | null
  id: string
  symbol: string
  name: string
  enabled: boolean
  archived?: boolean
  created: string
  expires: string
  at: number
  checked: number
  error?: string
  currency: string
  fund: boolean
  mode: EvidenceRule
  window: number
  limit: number | null
  origin: PinView
  latest: PinView
  observations: number
  missedChecks: number
  interrupted: boolean
  status: keyof typeof import('../shared/pin.mjs').pinState
  hit?: { date: string; seen: string; view: PinView }
  results: {
    h: number
    end: string
    immediate: PathStats
    waited: PathStats
    difference: number
    partial: boolean
  }[]
  changes: { title: string; detail: string; time: number; date: string }[]
  criteria: string[]
  baseline: {
    ma20: number
    ma60: number
    dd: number
    adjusted?: number
    operating?: number
    source: string
    diligence: string
  }
  progress?: number
  start?: string
  waitStart?: string
}
export type Lens =
  | { error: string }
  | {
      error?: never
      date: string
      period: string
      price: number
      cap: number
      multiple: number | null
      turnaround: boolean
      bank: boolean
      metric: string
      recurring: number | null
      cash: number | null
      free: number | null
      exits: number[]
      sample: number
      positive: number
      first: string
      last: string
      historical: boolean
      percentile: number | null
      typicalGrowth: number | null
      growthCount: number
    }
export type StyleStats = {
  from: string
  to: string
  n: number
  fund: number
  benchmark: number
  mean: number
  ci: number[] | null
  tracking: number | null
  fit: number | null
  fundDD: number
  benchDD: number
  negativeMonths: number
  downEdge: number | null
  win: number
}
export type Style =
  | { error: string }
  | {
      error?: never
      all: StyleStats
      team: StyleStats | null
      within: boolean
      statement: string
      tenure?: string
      styleNames: string[]
      caveat: string
      last: { from: string; to: string; weights: number[]; applied: string }
      series: {
        from: string
        date: string
        trainThrough: string
        fund: number
        benchmark: number
        residual: number
        weights: number[]
      }[]
    }
export type StrategyCheck = {
  rule: string
  asOf: string
  status: string
  stale: boolean
  member: boolean
  guidance: string
  preview?: { rank?: number; style: string; reason: string }
  selectedMonths: number
  medianRelativePct: number | null
  waiting?: {
    meanPoints: number
    through: string
    from: string
    to: string
    months: number
    passed: boolean
    reached: number
    pairs: number
    ci: number[]
  }
}
