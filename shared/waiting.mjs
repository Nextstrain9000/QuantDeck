import { priceConditions } from './insight.mjs'
import { regime, validSeries } from './events.mjs'
import { timingProtocol as spec } from './lab/wait-protocol.mjs'
import { mean, sum, drawdown, quantile, blockInterval, round, pct } from './lab/stats.mjs'

export const plans = { entry: '站回均线', add: '回撤企稳' }
export const shortGap = (rows) =>
  rows.length >= spec.lookback &&
  !rows.some(({ date }, j) => j && Date.parse(date) - Date.parse(rows[j - 1].date) > 21 * 86400000)
export function pairInterval(diffs) {
  return blockInterval(diffs, { nBlocks: spec.repetitions, seed: spec.seed, block: spec.block })
}
export function priceSignal(rows) {
  if (!shortGap(rows)) return null
  const p = priceConditions(rows)
  return p.risk ? null : p.entry ? 'entry' : p.add ? 'add' : null
}
// Each branch sees the same start and the same end. Missed signals are flat,
// including rallies we would rather have caught. No future label can start a trade at t.
export function firstSignals(at, until, read) {
  const first = { entry: null, add: null }
  for (let i = at; i <= Math.min(until, at + spec.maxDelay); i++) {
    const tag = read(i)
    if (tag && first[tag] === null) first[tag] = i
    if (first.entry != null && first.add != null) break
  }
  return first
}
export function pairedExamples(rows, filter, first, last) {
  const samples = []
  const h = spec.personalHorizon
  for (let i = Math.max(first, spec.lookback - 1); i + h + 1 < last; i++) {
    if (regime(rows, i)?.key !== filter || !shortGap(rows.slice(i - spec.lookback + 1, i + 1))) continue
    const end = i + h + 1
    const point = (j) => {
      if (j == null) return { start: null, delay: null, gain: 0, dd: 0 }
      const begin = rows[j + 1]
      const path = rows.slice(j + 1, end + 1).map((x) => x.price / begin.price)
      return { start: begin.date, delay: j - i, gain: path.at(-1) - 1, dd: drawdown(path).worst }
    }
    const times = firstSignals(i, end - 2, (j) => priceSignal(rows.slice(j - spec.lookback + 1, j + 1)))
    const gap = rows
      .slice(i, end + 1)
      .some((r, j, a) => j && Date.parse(r.date) - Date.parse(a[j - 1].date) > 21 * 86400000)
    samples.push({
      date: rows[i].date,
      end: rows[end].date,
      gap,
      now: point(i),
      fixed: point(i + spec.fixedDelay),
      entry: point(times.entry),
      add: point(times.add),
    })
    i += h
  }
  return samples
}
function oneSummary(samples, key) {
  const reached = samples.filter((x) => x[key].start)
  const missed = samples.filter((x) => !x[key].start)
  const gaps = samples.map((x) => x[key].gain - x.now.gain)
  const stats = (k) => mean(samples.map((x) => x[k].gain))
  const worst = (k) => (samples.length ? Math.min(...samples.map((x) => x[k].dd)) : null)
  return {
    n: samples.length,
    hits: reached.length,
    interruptions: samples.filter((x) => x.gap).length,
    now: stats('now'),
    wait: stats(key),
    fixed: stats('fixed'),
    mean: mean(gaps),
    median: quantile(gaps, 0.5),
    ci: pairInterval(gaps),
    nowDD: worst('now'),
    waitDD: worst(key),
    better: gaps.filter((v) => v > 0).length,
    avoided: missed.filter((r) => r.now.gain < 0).length,
    missed: missed.filter((r) => r.now.gain > 0).length,
    missedPoints: samples.length
      ? sum(missed.map((r) => Math.max(0, r.now.gain))) / samples.length
      : null,
    avoidedPoints: samples.length
      ? -sum(missed.map((r) => Math.min(0, r.now.gain))) / samples.length
      : null,
    delay: mean(reached.map((x) => x[key].delay)),
  }
}
export function waitingStudy(bars, asOf = bars.at(-1)?.date) {
  const rows = bars.filter((b) => b.date <= asOf)
  if (
    !validSeries(rows) ||
    rows.length < 125 ||
    rows.at(-1).date !== asOf ||
    !shortGap(rows.slice(-spec.lookback))
  )
    return null
  const focus = regime(rows)
  const split = 64 + Math.floor(((rows.length - 64) * 2) / 3)
  const early = pairedExamples(rows, focus.key, 0, split),
    late = pairedExamples(rows, focus.key, split, rows.length)
  const samples = [...early, ...late]
  const evaluate = (key) => {
    const a = oneSummary(early, key),
      b = oneSummary(late, key),
      all = oneSummary(samples, key)
    const label =
      all.n && all.hits === 0
        ? '没有等到信号'
        : all.n < spec.minimumEvents || a.n < spec.minimumHalf || b.n < spec.minimumHalf
          ? '同类样本不足'
          : all.interruptions
            ? '有长时间中断'
            : a.mean * b.mean <= 0
              ? '前后段方向不一致'
              : !all.ci || (all.ci[0] <= 0 && all.ci[1] >= 0)
                ? '无法确认差异'
                : all.mean > 0
                  ? '历史上等待占优'
                  : '历史上立即观察占优'
    return { ...all, first: { n: a.n, mean: a.mean }, later: { n: b.n, mean: b.mean }, label }
  }
  return {
    id: spec.id,
    asOf,
    from: rows[0].date,
    split: rows[split].date,
    match: focus.label,
    window: spec.maxDelay,
    horizon: spec.personalHorizon,
    entry: evaluate('entry'),
    add: evaluate('add'),
    samples,
  }
}
export function waitingBrief(w, key = 'entry') {
  if (!w || !Object.hasOwn(plans, key)) return
  const a = w[key]
  return {
    id: w.id,
    from: w.from,
    through: w.asOf,
    match: w.match,
    rule: plans[key],
    verdict: a.label,
    sample: a.n,
    reached: a.hits,
    missedRallies: a.missed,
    avoidedLosses: a.avoided,
    meanImmediatePct: pct(a.now),
    meanWaitingPct: pct(a.wait),
    meanFixedFivePct: pct(a.fixed),
    meanGapPoints: pct(a.mean),
    interval95Points: a.ci?.map((x) => pct(x)),
    first: round(a.first.mean == null ? null : 100 * a.first.mean, 2),
    later: round(a.later.mean == null ? null : 100 * a.later.mean, 2),
    method:
      '同一标的相似行情，下一观察值起算或最多等 ' +
      w.window +
      ' 次后信号出现的下一次起算，同一终点，跨度 ' +
      w.horizon +
      ' 次。没等到按零。只对照价格毛回报，未回填历史财报、费用、申购条件或个性化上限。',
  }
}
