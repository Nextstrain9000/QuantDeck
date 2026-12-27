import { avg, stats } from './engine.mjs'
export const universes = {
  cn: '沪深 300',
  hk: '港股样本',
  us: '美股样本',
  gp: '股票型',
  hh: '混合型',
  zs: '指数型',
  zq: '债券型',
  qdii: 'QDII',
}
export const isStock = (k) => ['cn', 'hk', 'us'].includes(k)
export const modes = ['综合', '价值', '趋势', '稳健']
export const factors = ['区间回报', '近期趋势', '夏普比率', '回撤控制', '低波动', '估值']
export function weights(mode, stock) {
  const rows = stock
    ? [
        [20, 15, 25, 10, 5, 25],
        [10, 10, 15, 10, 5, 50],
        [30, 35, 15, 5, 5, 10],
        [10, 5, 25, 25, 20, 15],
      ]
    : [
        [25, 15, 30, 20, 10, 0],
        [25, 15, 30, 20, 10, 0],
        [40, 30, 15, 10, 5, 0],
        [10, 5, 30, 30, 25, 0],
      ]
  return rows[Math.max(0, modes.indexOf(mode))]
}
export const round = (n) => (Number.isFinite(n) ? +n.toFixed(4) : null)
// Use the last observation at or before each calendar boundary, with a limited allowance for holidays.
/**
 * @template {{ date: string }} T
 * @param {T[]} bars
 * @param {number} months
 * @returns {T[]}
 */
export function windowBars(bars, months) {
  if (!bars.length) return []
  const d = new Date(bars.at(-1).date + 'T00:00:00Z')
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - months)
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, end))
  const idx = bars.findLastIndex((b) => b.date <= d.toISOString().slice(0, 10))
  if (idx < 0 || +d - Date.parse(bars[idx].date) > 15 * 86400000) return []
  const data = bars.slice(idx)
  return data.length < months * 14 ? [] : data
}
export function summarize(bars) {
  const clean = bars.filter((b) => Number.isFinite(b.price) && b.price > 0)
  if (!clean.length || clean.some((b, i) => i > 0 && b.date <= clean[i - 1].date)) return null
  const periods = {}
  for (const n of [1, 3, 6, 12]) {
    const list = windowBars(clean, n)
    if (!list.length) continue
    const { roi, sharpe, sortino, vol, dd } = stats(list.map((b) => b.price))
    periods[n] = {
      start: list[0].date,
      roi: round(roi),
      sharpe: round(sharpe),
      sortino: round(sortino),
      dd: round(dd),
      vol: round(vol),
    }
  }
  if (!periods[3]) return null
  const last = clean.at(-1)
  const ma = (n) => avg(clean.slice(-n).map((b) => b.price))
  const trend = clean.length >= 60 ? (ma(20) / ma(60) - 1) * 100 : null
  const points = clean.slice(-65).map((b) => round(b.price))
  return { date: last.date, price: last.nav ?? last.price, trend: round(trend), points, periods }
}
export function percentile(values, x, reverse = false) {
  if (!Number.isFinite(x)) return 0
  if (values.length <= 1) return 50
  let below = 0,
    same = 0
  for (const v of values)
    if (v < x) below++
    else if (v === x) same++
  const value = (100 * (below + (same - 1) / 2)) / (values.length - 1)
  return reverse ? 100 - value : value
}
export function rank(rows, months, mode, stock) {
  const valid = rows.filter(
    (r) => r.periods[months]?.sharpe != null && r.trend != null && r.periods[months].vol > 0,
  )
  const mapped = valid.map((r) => {
    const m = r.periods[months]
    return [m.roi, r.trend, m.sharpe, m.dd, -m.vol, r.pe > 0 ? -r.pe : null]
  })
  const arrays = Array.from({ length: 6 }, (_, i) => mapped.map((r) => r[i]).filter(Number.isFinite))
  const w = weights(mode, stock)
  return valid
    .map((r, i) => {
      const grades = mapped[i].map((v, j) => Math.round(percentile(arrays[j], v)))
      const score = grades.reduce((v, g, j) => v + g * w[j], 0) / 100
      return { ...r, ...r.periods[months], grades, score }
    })
    .sort((a, b) => b.score - a.score || b.sharpe - a.sharpe || a.symbol.localeCompare(b.symbol))
}

// Rank the complete universe before applying thresholds so a filter never changes a score.
export function passes(row, filters) {
  return (
    (filters.pe == null || (row.pe > 0 && row.pe <= filters.pe)) &&
    (filters.roi == null || row.roi >= filters.roi) &&
    (filters.sharpe == null || row.sharpe >= filters.sharpe) &&
    (filters.dd == null || -row.dd <= filters.dd)
  )
}
export function ruleName(rule) {
  const f = rule.filters
  return [
    universes[rule.scope],
    rule.months === 12 ? '近1年' : '近' + rule.months + '月',
    rule.mode,
    f.pe != null ? '市盈率 ≤ ' + f.pe : '',
    f.sharpe != null ? '夏普 ≥ ' + f.sharpe : '',
    f.roi != null ? '回报 ≥ ' + f.roi + '%' : '',
    f.dd != null ? '回撤幅度 ≤ ' + f.dd + '%' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
export function scanTop(rule, batch) {
  if (batch.busy || batch.error || !batch.updated || batch.updated <= rule.scanned || !batch.total)
    return
  const ranked = rank(batch.rows, rule.months, rule.mode, isStock(rule.scope))
  if (ranked.length < batch.total * 0.7) return
  const top = ranked.filter((r) => passes(r, rule.filters)).slice(0, 5)
  const entrants = rule.scanned
    ? top.filter((r) => !rule.members.some((m) => m.symbol === r.symbol))
    : []
  const members = top.map(({ symbol, name, score, date }) => ({ symbol, name, score, date }))
  return { members, entrants, scanned: batch.updated }
}
