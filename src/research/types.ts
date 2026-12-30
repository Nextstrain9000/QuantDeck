import type { earningsBridge, levels, valuationLens } from '../../shared/accounting.mjs'
export type Financial = {
  period: string
  notice: string
  sector: string
  stale: boolean
  bank: boolean
  roe: number | null
  roeChange: number | null
  revenue: number | null
  profit: number | null
  adjusted: number | null
  growth: number | null
  revenueGrowth: number | null
  gross: number | null
  eps: number | null
  debt: number | null
  assets: number | null
  liabilities: number | null
  cash: number | null
  operating: number | null
  investing: number | null
  financing: number | null
  capex: number | null
  free: number | null
  conversion: number | null
  cashChange: number | null
}
export type Peer = {
  from?: string
  to?: string
  metric: string
  count: number
  median: number | null
  discount: number | null
}
type Team = { team: string; start: string; end: string | null; roi: number | null; days: number | null }
type Term = {
  comparison: {
    label: string
    date: string
    roi: number
    avg: number
    edge: number
    rank: number
    size: number
  }[]
  current: Team
  prior: Team[]
  start: string
  end: string
  roi: number | null
  dd: number | null
  sharpe: number | null
  positive: number | null
  windows: number
  notes: string[]
  n: number
  full: boolean
}
type Timing = {
  financeOK?: boolean
  eligibility?: string
  state: string
  label: string
  date: string
  ma20?: number
  ma60?: number
  price?: number
  dd?: number
  bias?: number
  checks: { name: string; ok: boolean; detail: string }[]
  reasons: string[]
}
export type Dossier = {
  anchor?: import('../decisionData').PriceAnchor
  currency?: string
  bridge: ReturnType<typeof earningsBridge>
  levels: ReturnType<typeof levels>
  valuation: ReturnType<typeof valuationLens>
  checkpoints: string[]
  name: string
  symbol: string
  price: number
  reports: Financial[]
  notes: string[]
  peer?: Peer
  peerDate?: string
  quoteDate?: string
  team?: Term
  fund?: { status: string; cash: boolean; benchmark: string }
  timing: Timing
  pe: number | null
  pb: number | null
  source: string
}
export type MacroPoint = {
  label: string
  unit: string
  period: string
  stale: boolean
  value: number
  delta: number
  values: number[]
}
type Sector = {
  name: string
  count: number
  roi: number
  breadth: number
  growth: number | null
  pe: number | null
}
export type PulseData = { economic: MacroPoint[]; sectors: Sector[]; date: string; busy: boolean }
