import { setImmediate as release } from 'node:timers/promises'
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import {
  seriesGrid,
  factorHistory,
  rankOutcome,
  sensitivity,
  stylesFor,
  usable,
  forwardReturns,
} from '../shared/factors.mjs'
import { marketDay } from '../shared/review.mjs'
import { rank, isStock } from '../shared/rank.mjs'

const dir = path.join(process.env.DATA_DIR || 'data', 'rank-v2')
const file = (key) => path.join(dir, key + '-scorecard-v2.json')

export function updatedRecord(previous, grid, rows, scope, now) {
  const day = marketDay(scope, now),
    latest = grid.dates.at(-1)
  if (!latest || latest > day) return previous
  const record = structuredClone(previous || { started: day, cohorts: [], pending: null })
  const old = record.pending
  if (old) {
    const future = grid.dates.filter((d) => d > old.day)
    if (!grid.dates.includes(old.last)) return { ...record, warning: '原观察日已不在历史窗口，暂停追踪' }
    if (old.start && future[0] !== old.start) return { ...record, warning: '行情日期修订，暂停追踪' }
    old.start = future[0]
    old.observed = Math.max(0, future.length - 1)
    if (future.length < 21) return record
    const end = future[20]
    const returns = forwardReturns(grid, old.symbols, old.start, end)
    const byMode = Object.fromEntries(
      stylesFor(scope).map((style) => [style, rankOutcome(old.byStyle[style], returns)]),
    )
    record.cohorts = [...record.cohorts, { day: old.day, start: old.start, end, byMode }].slice(-120)
    record.pending = null
  }
  const full = rank(rows, 12, '综合', isStock(scope), scope === 'cn')
  const data = full.filter((x) => x.date === latest && (scope !== 'cn' || (x.fin && !x.fin.stale)))
  if (!usable(data.length, rows.length) || Date.parse(day) - Date.parse(latest) > 8 * 86400000)
    return record
  const info = sensitivity(full, scope)
  record.pending = {
    day,
    last: latest,
    observed: 0,
    symbols: data.map((r) => r.symbol),
    byStyle: Object.fromEntries(
      stylesFor(scope).map((style) => [style, data.map((r) => info.get(r.symbol).scores[style])]),
    ),
  }
  record.warning = ''
  return record
}
export async function auditBatch(scope, rows, series, now) {
  const grid = seriesGrid(series)
  let prev
  try {
    prev = JSON.parse(readFileSync(file(scope), 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  const state = updatedRecord(prev, grid, rows, scope, now)
  if (!state) return null
  const { cohorts, pending, started, warning } = state
  const snapshot = {
    started,
    warning,
    day: pending?.day,
    count: pending?.symbols.length,
    observed: pending?.observed,
    start: pending?.start,
    cohorts: cohorts.slice(-20),
  }
  const history = await factorHistory(grid, scope, release)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeFileSync(file(scope) + '.tmp', JSON.stringify(state), { mode: 0o600 })
  renameSync(file(scope) + '.tmp', file(scope))
  return { snapshot, history }
}
