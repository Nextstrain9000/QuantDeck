import { protocol as spec, alternatives } from './protocol.mjs'
import { simulate } from './portfolio.mjs'
import {
  mean,
  quantile,
  spearman,
  stdev,
  sum,
  compound,
  blockInterval,
  drawdown,
  trailingWindows,
  round,
  clean,
} from './stats.mjs'

const runs = {
  primary: { detail: true },
  equal: { variant: 'equal' },
  tracker: { variant: 'tracker', costFactor: 0 },
  index: { variant: 'index', costFactor: 0 },
  simple: { variant: 'simple' },
  quality: { variant: 'quality' },
  matched: { variant: 'matched' },
  uncapped: { variant: 'uncapped' },
  exQuality: { variant: 'exQuality' },
  doubled: { costFactor: spec.stress },
  gross: { costFactor: 0 },
  equalGross: { variant: 'equal', costFactor: 0 },
  matchedGross: { variant: 'matched', costFactor: 0 },
  delayed: { delay: 2 },
}
const delta = (a, b) => a.map((x, i) => x - b[i])
const win = (a) => (a.length ? a.filter((x) => x > 0).length / a.length : null)
const sumField = (rows, key) => sum(rows.map((r) => r[key]))
function performance(track, peers, dates) {
  const values = track.map((x) => x.gain),
    total = compound(values)
  const excess = delta(
    values,
    peers.map((x) => x.gain),
  )
  const path = [],
    calendar = []
  let cum = 1
  for (const item of track) {
    const k = dates.indexOf(item.start)
    for (let j = 0; j < item.path.length; j++) {
      path.push(cum * item.path[j])
      calendar.push(dates[k + j])
    }
    cum *= 1 + item.gain
  }
  const span = (Date.parse(track.at(-1).stop) - Date.parse(track[0].start)) / 86400000
  const dd = drawdown(path),
    sd = stdev(values),
    te = stdev(excess)
  return {
    total,
    annual: (1 + total) ** (365.25 / span) - 1,
    drawdown: dd.worst,
    peak: calendar[Math.max(0, dd.from)],
    trough: calendar[Math.max(0, dd.to)],
    volatility: sd != null ? sd * Math.sqrt(12) : null,
    sharpe: sd ? (mean(values) / sd) * Math.sqrt(12) : null,
    information: te ? (mean(excess) / te) * Math.sqrt(12) : null,
    positive: win(values),
    win: win(excess),
    turnover: mean(track.map((x) => x.turnover)),
    buy: sumField(track, 'bought'),
    sell: sumField(track, 'sold'),
    cost: sumField(track, 'cost'),
    blocked: sum(track.map((x) => x.blocked.length)),
    retried: sumField(track, 'retried'),
    quotedGaps: sumField(track, 'stale'),
    maxGap: Math.max(...track.map((x) => x.maxGap)),
    converted: sum(track.map((x) => x.converted.length)),
    first: track[0].start,
    last: track.at(-1).stop,
    count: track.length,
  }
}
export function factorDiagnostic(slice, market, next) {
  const start = slice.i + 1,
    end = next.i + 1
  const outcomes = []
  for (const row of slice.rows) {
    if (!row.factors) continue
    const x = market.stocks[row.symbol]
    if (!x.valid[start] || !x.valid[end]) continue
    outcomes.push({ row, r: x.chain[end] / x.chain[start] - 1 })
  }
  const values = outcomes.map((x) => x.r)
  const ic = {}
  for (const key of ['score', 'quality', 'momentum', 'value', 'safety']) {
    ic[key] = spearman(
      outcomes.map(({ row }) => (key === 'score' ? row.score : row.factors[key])),
      values,
    )
  }
  const buckets = Array.from({ length: 5 }, (_, i) =>
    mean(outcomes.filter((x) => x.row.bucket === i + 1).map((x) => x.r)),
  )
  return { n: values.length, ic, buckets }
}
export function decision(stats, checks) {
  const { primary: a, equal: b, tracker: t, doubled: d } = stats
  const tests = [
    ['months', '完整留后月数达到 ' + spec.minCheck, a.count >= spec.minCheck],
    ['data', '各期报价、估值与入选数量达标', checks.bad === 0],
    ['equal', '累计净收益超过当期等权', a.total > b.total],
    ['tracker', '累计净收益超过 510300', a.total > t.total],
    ['hit', '月度胜等权至少一半', a.win >= spec.minWins],
    ['stress', '双倍成本后仍胜等权', d.total > b.total],
    ['interval', '平均月超额的 95% 区间下界大于零', (checks.ci?.[0] ?? -1) > 0],
  ]
  const state = !tests.slice(0, 2).every((r) => r[2])
    ? 'insufficient'
    : tests.every((r) => r[2])
      ? 'qualified'
      : 'failed'
  return {
    state,
    tests: tests.map(([key, label, pass]) => ({ key, label, pass })),
    summary: {
      insufficient: '资料或样本不足，保留观察',
      failed: '未通过留后检验，暂停策略信号',
      qualified: '历史检验达标，仍需前瞻验证',
    }[state],
  }
}
function drawSeries(results, k, length) {
  const records = [],
    acc = {}
  for (let j = k; j < k + length; j++) {
    const row = { date: results.primary[j].stop, gains: {} }
    for (const [key, run] of Object.entries(results)) {
      if (!run[j]) continue
      acc[key] = (acc[key] ?? 1) * (1 + run[j].gain)
      row.gains[key] = acc[key] - 1
    }
    records.push(row)
  }
  return records
}
export function section(results, periods, dates, from, to) {
  const subset = periods.slice(from, to)
  if (!subset.length) return null
  const stats = {}
  for (const [key, run] of Object.entries(results)) {
    const series = run.slice(from, to)
    if (series.length === subset.length)
      stats[key] = performance(series, results.equal.slice(from, to), dates)
  }
  const returns = (key) => subset.map((p) => p.gains[key])
  const primary = returns('primary'),
    equal = returns('equal'),
    excess = delta(primary, equal)
  const ci = blockInterval(excess, spec)
  const failures = subset.filter((x) => !x.quality.pass).map((x) => x.signalDate)
  const checks = {
    ci,
    bad: failures.length,
    failures,
    lowestPrice: Math.min(...subset.map((x) => x.quality.prices)),
    lowestValuation: Math.min(...subset.map((x) => x.quality.valuation)),
    meanExcess: mean(excess),
    medianExcess: quantile(excess, 0.5),
    worst: subset[excess.indexOf(Math.min(...excess))].signalDate,
    best: subset[excess.indexOf(Math.max(...excess))].signalDate,
  }
  const diagnostic = {}
  for (const key of ['score', 'quality', 'momentum', 'value', 'safety']) {
    const a = clean(subset.map((p) => p.diagnostic.ic[key]))
    diagnostic[key] = { ic: mean(a), win: win(a), interval: blockInterval(a, spec), n: a.length }
  }
  const buckets = Array.from({ length: 5 }, (_, i) =>
    mean(clean(subset.map((p) => p.diagnostic.buckets[i]))),
  )
  const rolling = delta(trailingWindows(primary, 12), trailingWindows(equal, 12))
  const attribution = {
    allocation: mean(delta(returns('matchedGross'), returns('equalGross'))),
    selection: mean(delta(returns('gross'), returns('matchedGross'))),
    costs: mean(delta(primary, returns('gross'))) - mean(delta(equal, returns('equalGross'))),
  }
  const leaveOneOut = excess.map(
    (_, i) => compound(primary.filter((_, j) => i !== j)) - compound(equal.filter((_, j) => i !== j)),
  )
  const sensitivity = {
    min: Math.min(...leaveOneOut),
    max: Math.max(...leaveOneOut),
    lostEdge: leaveOneOut.filter((x) => x <= 0).length,
    bestRemoved: subset[leaveOneOut.indexOf(Math.min(...leaveOneOut))].signalDate,
  }
  const regimes = {}
  for (const [state, group] of Map.groupBy(subset, (p) => p.regime)) {
    const spread = group.map((p) => p.gains.primary - p.gains.equal)
    regimes[state] = {
      n: group.length,
      mean: mean(spread),
      win: win(spread),
      interval: blockInterval(spread, spec),
    }
  }
  const years = Array.from(
    Map.groupBy(subset, (p) => p.start.slice(0, 4)),
    ([year, group]) => ({
      year,
      n: group.length,
      gains: Object.fromEntries(
        ['primary', 'equal', 'tracker', 'index', 'simple'].map((k) => [
          k,
          compound(group.map((x) => x.gains[k])),
        ]),
      ),
    }),
  )
  return {
    stats,
    checks,
    diagnostic,
    buckets,
    sensitivity,
    regimes,
    years,
    attribution,
    rolling: rolling.length
      ? {
          count: rolling.length,
          worst: Math.min(...rolling),
          best: Math.max(...rolling),
          win: win(rolling),
        }
      : null,
    curve: drawSeries(results, from, subset.length),
  }
}
export function marketRegime(market, k) {
  const price = market.stocks.sh510300.chain
  const ma = mean(price.slice(k - 199, k + 1))
  const direction = price[k] >= ma ? '上行' : '下行'
  return direction + (price[k] / price[k - 63] - 1 >= 0 ? ' · 近季强' : ' · 近季弱')
}

export function replay({ panel, slices }, onProgress = () => {}) {
  const closed = slices.filter((s) => !s.preview)
  if (closed.length < 2) throw Error('月度信号不足')
  const results = {}
  for (const [key, config] of Object.entries(runs)) {
    results[key] = simulate(panel, closed, config)
    onProgress(
      '扣成本并核算基准',
      Object.keys(results).length,
      Object.keys(runs).length,
      alternatives[key] || '分解成本影响',
    )
  }
  const periods = results.primary.map((r, j) => {
    const slot = closed[j]
    const gains = Object.fromEntries(
      Object.entries(results)
        .filter(([, v]) => v[j])
        .map(([key, v]) => [key, v[j].gain]),
    )
    return {
      start: r.start,
      stop: r.stop,
      signalDate: r.signalDate,
      cut: slot.cut,
      quality: slot.quality,
      regime: marketRegime(panel, slot.i),
      gains,
      diagnostic: factorDiagnostic(slot, panel, closed[j + 1]),
      turnover: r.turnover,
      buy: r.bought,
      sell: r.sold,
      cost: r.cost,
      idle: r.idle,
      blocked: r.blocked.length,
      stale: r.stale,
    }
  })
  const split = periods.findIndex((r) => r.start >= spec.checkFrom)
  if (split < 1) throw Error('缺少分段检验期')
  const all = section(results, periods, panel.dates, 0, periods.length)
  const early = section(results, periods, panel.dates, 0, split)
  const check = section(results, periods, panel.dates, split, periods.length)
  const verdict = decision(check.stats, check.checks)
  return { periods, all, early, check, verdict, results }
}
export function reduced(value, precision = 7) {
  return JSON.parse(JSON.stringify(value, (_, v) => (typeof v === 'number' ? round(v, precision) : v)))
}
