import { avg, stats } from './engine.mjs'
import { median } from './insight.mjs'
import { modes, weights, round, isStock, factors } from './rank.mjs'
import { validSeries } from './events.mjs'

export const stylesFor = (scope) =>
  scope === 'cn' ? modes : isStock(scope) ? modes.slice(0, 4) : ['综合', '趋势', '稳健']
export const usable = (n, total) => n >= Math.max(12, Math.ceil(total * 0.7))
const ratio = (a, b) => 100 * (a / b - 1)

// Average rank within ties, starting at one. No arbitrary superiority for
// the first ticker of two with the same score.
export function midRanks(values) {
  const order = values.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x)
  const out = []
  for (let i = 0; i < order.length;) {
    let j = i + 1
    while (j < order.length && order[j].x === order[i].x) j++
    for (let t = i; t < j; t++) out[order[t].i] = (i + 1 + j) / 2
    i = j
  }
  return out
}
export function spearman(x, y) {
  if (
    x.length < 3 ||
    x.length !== y.length ||
    x.some((v) => !Number.isFinite(v)) ||
    y.some((v) => !Number.isFinite(v))
  )
    return null
  const a = midRanks(x),
    b = midRanks(y),
    mean = (x.length + 1) / 2
  const product = (p, q) => p.reduce((s, v, i) => s + (v - mean) * (q[i] - mean), 0)
  const den = Math.sqrt(product(a, a) * product(b, b))
  return den > 0 ? product(a, b) / den : null
}

// Reuse the full universe grades, even when the UI filters the result.
// Count only styles applicable to this scope.
export function sensitivity(rows, scope) {
  const alternatives = stylesFor(scope),
    book = new Map()
  const score = (row, w) => round(row.grades.reduce((a, g, i) => a + g * w[i], 0) / 100)
  for (const style of alternatives) {
    const w = weights(style, isStock(scope), scope === 'cn')
    const scores = rows.map((r) => score(r, w))
    const ranks = midRanks(scores.map((x) => -x))
    rows.forEach((r, i) => {
      if (!book.has(r.symbol)) book.set(r.symbol, { ranks: {}, scores: {}, top: 0, total: rows.length })
      const record = book.get(r.symbol)
      record.ranks[style] = ranks[i]
      record.scores[style] = scores[i]
      if (ranks[i] <= rows.length * 0.2) record.top++
    })
  }
  return book
}

export function drivers(row, mode, scope) {
  const w = weights(mode, isStock(scope), scope === 'cn')
  const list = row.grades
    .map((g, i) => ({ name: factors[i], points: round(((g - 50) * w[i]) / 100) }))
    .sort((a, b) => b.points - a.points)
  return {
    strong: list.filter((x) => x.points > 0).slice(0, 2),
    weak: list
      .filter((x) => x.points < 0)
      .slice(-2)
      .reverse(),
  }
}

// Set top/bottom groups BEFORE looking up future performance. Do not promote
// the next instrument when an original member stops trading or drops out.
export function rankOutcome(scores, returns) {
  if (scores.length < 12 || scores.length !== returns.length || scores.some((x) => !Number.isFinite(x)))
    return null
  const ranked = midRanks(scores.map((x) => -x))
  const limit = Math.floor(scores.length * 0.2)
  const pairs = returns.map((r, i) => ({ score: scores[i], r, rank: ranked[i] }))
  const top = pairs.filter((x) => x.rank <= limit)
  const bottom = pairs.filter((x) => x.rank > scores.length - limit)
  const observed = (xs) => xs.filter((p) => Number.isFinite(p.r))
  const valid = observed(pairs)
  const group = (xs) =>
    xs.length >= 2 && observed(xs).length >= xs.length * 0.7 ? avg(observed(xs).map((x) => x.r)) : null
  const high = group(top),
    low = group(bottom),
    all = group(pairs)
  const enough = usable(valid.length, scores.length)
  const correlation = enough
    ? spearman(
        valid.map((x) => x.score),
        valid.map((x) => x.r),
      )
    : null
  return {
    n: scores.length,
    paired: valid.length,
    topN: top.length,
    topPaired: observed(top).length,
    ic: correlation,
    top: enough ? round(high) : null,
    bottom: enough ? round(low) : null,
    mean: enough ? round(all) : null,
    edge: enough && high != null ? high - all : null,
    spread: enough && high != null && low != null ? round(high - low) : null,
  }
}

export function seriesGrid(series) {
  const data = new Map(),
    counts = new Map()
  for (const [symbol, bars] of series) {
    if (!validSeries(bars)) continue
    const row = new Map()
    for (const b of bars) {
      counts.set(b.date, (counts.get(b.date) || 0) + 1)
      row.set(b.date, b.price)
    }
    data.set(symbol, row)
  }
  const dates = [...counts.keys()].filter((d) => counts.get(d) >= Math.ceil(series.size * 0.6)).sort()
  return { data, dates }
}

export function forwardReturns(grid, symbols, start, end) {
  return symbols.map((s) => {
    const prices = grid.data.get(s)
    const a = prices?.get(start),
      b = prices?.get(end)
    return a && b ? ratio(b, a) : null
  })
}

export function crossSection(grid, dateIndex) {
  if (dateIndex < 63) return []
  const lookback = grid.dates.slice(dateIndex - 63, dateIndex + 1)
  const rows = []
  for (const [symbol, data] of grid.data) {
    const prices = lookback.map((d) => data.get(d))
    if (prices.some((v) => !v)) continue
    const { roi, sharpe, dd, vol } = stats(prices)
    if (!Number.isFinite(sharpe) || vol <= 0) continue
    const trend = ratio(avg(prices.slice(-20)), avg(prices.slice(-60)))
    rows.push({ symbol, signals: [roi, trend, sharpe, dd, -vol] })
  }
  if (!usable(rows.length, grid.data.size)) return []
  const grades = Array.from({ length: 5 }, (_, k) =>
    midRanks(rows.map((r) => r.signals[k])).map((rank) =>
      Math.round(((rank - 1) * 100) / (rows.length - 1)),
    ),
  )
  return rows.map(({ symbol }, i) => ({ symbol, grades: grades.map((arr) => arr[i]) }))
}

function summarizeOutcome(rows) {
  const valid = rows.filter((x) => x.ic != null)
  const edges = valid.filter((x) => x.edge != null).map((x) => x.edge)
  return {
    n: valid.length,
    meanIC: valid.length ? round(avg(valid.map((x) => x.ic))) : null,
    positive: valid.filter((x) => x.ic > 0).length,
    edgeN: edges.length,
    edge: round(median(edges)),
    beat: edges.filter((v) => v > 0).length,
    worst: edges.length ? round(Math.min(...edges)) : null,
  }
}
export function summarizeSlices(rows) {
  const middle = Math.floor((rows.length * 2) / 3)
  const early = summarizeOutcome(rows.slice(0, middle)),
    recent = summarizeOutcome(rows.slice(middle))
  const all = summarizeOutcome(rows)
  const note =
    early.n < 5 || recent.n < 5
      ? '分段不足，暂不判定'
      : Math.sign(early.meanIC) !== Math.sign(recent.meanIC)
        ? '前后方向变化'
        : all.meanIC > 0
          ? '两段平均相关均为正'
          : all.meanIC < 0
            ? '两段平均相关均为负'
            : '未见方向'
  return { all, early, recent, note, rows }
}
// Diagnostic only. We do not possess point-in-time constituent histories
// or unmodified historical financial statements. Top-performing fund
// shortlists are intentionally NOT retroactively tested.
export async function factorHistory(grid, scope, release = async () => {}) {
  if (!isStock(scope)) return null
  const { dates } = grid
  const modes = stylesFor(scope)
  const plans = Array.from({ length: 21 }, () => Object.fromEntries(modes.map((x) => [x, []])))
  const results = Array.from({ length: 5 }, () => [])
  let skipped = 0
  // Repeat the same diagnostic at every possible starting offset. Events
  // do not overlap within an offset. Distinct offsets are NOT independent.
  for (let i = 63; i + 21 < dates.length; i++) {
    const offset = (i - 63) % 21
    if (i % 5 === 0) await release()
    const rows = crossSection(grid, i)
    if (!rows.length) {
      if (!offset) skipped++
      continue
    }
    const start = dates[i + 1],
      end = dates[i + 21]
    const outcomes = forwardReturns(
      grid,
      rows.map((r) => r.symbol),
      start,
      end,
    )
    for (const mode of modes) {
      const w = weights(mode, true, scope === 'cn').slice(0, 5)
      const scores = rows.map((r) => r.grades.reduce((acc, g, j) => acc + g * w[j], 0))
      plans[offset][mode].push({ date: dates[i], start, end, ...rankOutcome(scores, outcomes) })
    }
    if (!offset)
      for (const [k, ts] of results.entries()) {
        ts.push(
          rankOutcome(
            rows.map((r) => r.grades[k]),
            outcomes,
          ),
        )
      }
  }
  const styles = {}
  for (const style of modes) {
    const shifts = plans
      .map((p, offset) => ({
        offset,
        ...summarizeOutcome(p[style]),
        worstPeriod: worstPeriod(p[style]),
      }))
      .filter((x) => x.n >= 5)
    const worst = shifts.filter((x) => x.worstPeriod).sort((a, b) => a.worst - b.worst)[0]
    const coefficients = shifts.map((v) => v.meanIC)
    const edges = shifts.map((v) => v.edge).filter(Number.isFinite)
    const range = (xs) => (xs.length ? [Math.min(...xs), Math.max(...xs)] : null)
    const bounds = range(coefficients)
    const instability = bounds && bounds[0] < 0 && bounds[1] > 0
    styles[style] = {
      ...summarizeSlices(plans[0][style]),
      shifts,
      robustness: {
        schedules: shifts.length,
        range: bounds,
        medianIC: round(median(coefficients)),
        edgeRange: range(edges),
        medianEdge: round(median(edges)),
        worstOffset: worst?.offset,
        worstPeriod: worst?.worstPeriod,
        positive: shifts.filter((x) => x.meanIC > 0).length,
        verdict:
          shifts.length < 21
            ? '起点样本不足'
            : instability
              ? '更换起点后方向变化'
              : bounds[0] > 0
                ? '各起点均为正'
                : bounds[1] < 0
                  ? '各起点均为负'
                  : '方向不明确',
      },
    }
  }
  return {
    from: dates[0],
    to: dates.at(-1),
    size: grid.data.size,
    skipped,
    factors: results.map((ts, i) => ({ name: factors[i], ...summarizeOutcome(ts) })),
    styles,
  }
}

export function worstPeriod(rows) {
  const row = rows
    ?.filter((v) => Number.isFinite(v.ic) && Number.isFinite(v.edge))
    .sort((a, b) => a.edge - b.edge)[0]
  if (!row) return null
  return {
    signal: row.date,
    start: row.start,
    end: row.end,
    topN: row.topPaired,
    paired: row.paired,
    top: row.top,
    average: row.mean,
    edge: round(row.edge),
  }
}
export function worstText(w) {
  if (!w) return ''
  return (
    '前组超额最低的一期从 ' +
    w.start +
    ' 到 ' +
    w.end +
    '，前组 ' +
    w.topN +
    ' 只平均 ' +
    w.top.toFixed(2) +
    '%，同期全部 ' +
    w.paired +
    ' 只平均 ' +
    w.average.toFixed(2) +
    '%，差值 ' +
    w.edge.toFixed(2) +
    ' 个百分点。'
  )
}
