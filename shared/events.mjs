import { avg, stats } from './engine.mjs'
import { median, priceConditions, abovePrice } from './insight.mjs'

const rounded = (x) => (Number.isFinite(x) ? Number(x.toFixed(3)) : null)
const change = (end, start) => (end / start - 1) * 100
const DAY = 86400000
export function validSeries(bars) {
  return (
    bars.length > 0 &&
    bars.every(
      ({ date, price }, i) =>
        Number.isFinite(price) &&
        price > 0 &&
        /^\d{4}-\d\d-\d\d$/.test(date) &&
        Number.isFinite(Date.parse(date)) &&
        new Date(date).toISOString().slice(0, 10) === date &&
        (!i || date > bars[i - 1].date),
    )
  )
}
export function regime(bars, i = bars.length - 1) {
  if (i < 64) return null
  const avgAt = (k, n) => avg(bars.slice(k + 1 - n, k + 1).map((b) => b.price))
  const last = bars[i].price
  const mean20 = avgAt(i, 20),
    mean60 = avgAt(i, 60)
  const trend = abovePrice(mean20, mean60) && !abovePrice(avgAt(i - 5, 60), mean60)
  const above = abovePrice(last, mean20)
  const dd = Number(change(last, Math.max(...bars.slice(i - 59, i + 1).map((b) => b.price))).toFixed(4))
  const depth = dd > -4 ? 0 : dd > -12 ? 1 : 2
  return {
    key: Number(trend) + '-' + Number(above) + '-' + depth,
    label: [
      trend ? '中期向上' : '中期未确认',
      above ? '高于20日线' : '未站上20日线',
      ['回撤不足4%', '回撤4%至不足12%', '回撤至少12%'][depth],
    ].join(' · '),
  }
}
function percentile(sorted, p) {
  if (!sorted.length) return null
  const i = p * (sorted.length - 1),
    v = Math.floor(i)
  return sorted[v] + (i - v) * (sorted[Math.ceil(i)] - sorted[v])
}
export function distribution(values) {
  const n = values.length
  const result = values.map((r) => r.roi).sort((a, b) => a - b)
  const pairs = values.filter((r) => Number.isFinite(r.benchmark))
  const excess = pairs.map((r) => r.roi - r.benchmark)
  const wins = values.filter((r) => r.roi > 0).length
  return {
    n,
    wins,
    interruptions: values.filter((v) => v.interrupted).length,
    positive: n ? rounded((100 * wins) / n) : null,
    median: rounded(median(result)),
    mean: n ? rounded(avg(result)) : null,
    p25: rounded(percentile(result, 0.25)),
    p75: rounded(percentile(result, 0.75)),
    worst: n ? rounded(result[0]) : null,
    maxDrawdown: n ? rounded(Math.min(...values.map((r) => r.dd))) : null,
    paired: pairs.length,
    beat: pairs.length ? rounded((100 * excess.filter((v) => v > 0).length) / pairs.length) : null,
    excess: rounded(median(excess)),
    benchmark: rounded(median(pairs.map((r) => r.benchmark))),
  }
}
// A match is accepted at close t with data through t only. Its forward outcome
// starts at t+1. No event can set another start inside the same holding window.
export function sampleEvents(bars, benchmark, h, labels, filter, first, last) {
  const events = []
  let gaps = 0
  for (let i = first; i + h + 1 < last; i++) {
    if (!labels[i] || (filter && labels[i].key !== filter)) continue
    const start = bars[i + 1],
      exit = bars[i + h + 1]
    const path = bars.slice(i + 1, i + h + 2)
    const between = bars.slice(i - 64, i + 1)
    if (
      between.some((b, j) => j > 0 && Date.parse(b.date) - Date.parse(between[j - 1].date) > 21 * DAY)
    ) {
      gaps++
      continue
    }
    const from = benchmark.get(start.date),
      to = benchmark.get(exit.date)
    events.push({
      interrupted: bars
        .slice(i, i + h + 2)
        .some((v, j, a) => j > 0 && Date.parse(v.date) - Date.parse(a[j - 1].date) > 21 * DAY),
      date: bars[i].date,
      start: start.date,
      end: exit.date,
      openClose: start.price,
      endClose: exit.price,
      roi: rounded(change(exit.price, start.price)),
      dd: rounded(stats(path.map((b) => b.price)).dd),
      benchmark: from && to ? rounded(change(to, from)) : null,
    })
    i += h
  }
  return { events, gaps }
}
export function eventStudy(bars, bench = [], asOf = bars.at(-1)?.date) {
  bars = bars.filter((b) => b.date <= asOf)
  if (!validSeries(bars) || bars.length < 125 || bars.at(-1).date !== asOf) return null
  const labels = bars.map((_, i) => regime(bars, i))
  const focus = labels.at(-1)
  const split = 64 + Math.floor(((bars.length - 64) * 2) / 3)
  const benchmark = new Map((validSeries(bench) ? bench : []).map((b) => [b.date, b.price]))
  const patterns = bars.map((_, i) => {
    if (i < 69) return null
    const p = priceConditions(bars.slice(i - 69, i + 1))
    return { key: p.risk ? 'risk' : p.entry ? 'entry' : p.add ? 'add' : 'wait' }
  })
  const evaluate = (states, match) =>
    [5, 20, 60].map((h) => {
      const period = (a, b) => sampleEvents(bars, benchmark, h, states, match, a, b)
      const prior = period(64, split),
        recent = period(split, bars.length)
      const events = [...prior.events, ...recent.events]
      const baseline = [
        ...sampleEvents(bars, benchmark, h, states, null, 64, split).events,
        ...sampleEvents(bars, benchmark, h, states, null, split, bars.length).events,
      ]
      const all = distribution(events),
        early = distribution(prior.events),
        later = distribution(recent.events)
      const status =
        early.n < 5 || later.n < 5 || all.n < 12
          ? '样本不足'
          : early.median === 0 || later.median === 0
            ? '方向不明确'
            : Math.sign(early.median) !== Math.sign(later.median)
              ? '两段方向相反'
              : '两段方向一致'
      return {
        h,
        status,
        all,
        early,
        later,
        base: distribution(baseline),
        skipped: prior.gaps + recent.gaps,
        events,
      }
    })
  return {
    first: bars[0].date,
    last: asOf,
    split: bars[split].date,
    n: bars.length,
    label: focus.label,
    windows: evaluate(labels, focus.key),
    entry: evaluate(patterns, 'entry'),
    add: evaluate(patterns, 'add'),
  }
}

export function relativeRisk(bars, bench) {
  if (!validSeries(bars) || !validSeries(bench)) return null
  const map = new Map(bench.map((b) => [b.date, b.price]))
  const paired = bars.filter((b) => map.has(b.date)).slice(-253)
  if (paired.length < 64 || Date.parse(bars.at(-1).date) - Date.parse(paired.at(-1).date) > 7 * DAY)
    return null
  const x = paired.map((b) => b.price),
    y = paired.map((b) => map.get(b.date))
  const diff = (q) => q.slice(1).map((v, i) => v / q[i] - 1)
  const a = diff(x),
    b = diff(y),
    mx = avg(a),
    my = avg(b)
  const cov = avg(a.map((v, i) => (v - mx) * (b[i] - my)))
  const varx = avg(a.map((v) => (v - mx) ** 2)),
    vary = avg(b.map((v) => (v - my) ** 2))
  const spreads = a.map((v, i) => v - b[i]),
    mean = avg(spreads)
  const std = Math.sqrt(avg(spreads.map((v) => (v - mean) ** 2)))
  const slump = b.map((v, i) => (v < 0 ? a[i] - v : null)).filter(Number.isFinite)
  return {
    start: paired[0].date,
    end: paired.at(-1).date,
    n: a.length,
    asset: rounded(change(x.at(-1), x[0])),
    benchmark: rounded(change(y.at(-1), y[0])),
    excess: rounded(change(x.at(-1), x[0]) - change(y.at(-1), y[0])),
    beta: vary > 1e-12 ? rounded(cov / vary) : null,
    correlation: varx * vary > 1e-24 ? rounded(cov / Math.sqrt(varx * vary)) : null,
    trackingError: rounded(std * 100 * Math.sqrt(252)),
    ir: std > 1e-10 ? rounded((mean / std) * Math.sqrt(252)) : null,
    downDays: slump.length,
    downExcess: slump.length ? rounded(avg(slump) * 100) : null,
    maxDD: rounded(stats(x).dd),
    benchmarkDD: rounded(stats(y).dd),
  }
}
