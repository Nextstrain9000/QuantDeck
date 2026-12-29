import { blockInterval, compound, drawdown, mean, stdev, sum, round } from './lab/stats.mjs'
export const styleNames = [
  '沪深 300 ETF',
  '中证 500 全收益',
  '创业板 ETF',
  '红利 ETF',
  '恒生 ETF',
  '国债 ETF',
]
export const styleSymbols = ['sh510300', 'H00905', 'sz159915', 'sh510880', 'sz159920', 'sh511010']
const windowLength = 24
const gap = 1
function linear(matrix, y) {
  const n = y.length
  const a = matrix.map((row, i) => [...row, y[i]])
  for (let i = 0; i < n; i++) {
    let pivot = i
    for (let j = i + 1; j < n; j++) if (Math.abs(a[j][i]) > Math.abs(a[pivot][i])) pivot = j
    if (Math.abs(a[pivot][i]) < 1e-15) return null
    const tmp = a[pivot]
    a[pivot] = a[i]
    a[i] = tmp
    const p = a[i][i]
    for (let k = i; k <= n; k++) a[i][k] /= p
    for (let j = 0; j < n; j++) {
      if (j === i) continue
      const f = a[j][i]
      for (let k = i; k <= n; k++) a[j][k] -= f * a[i][k]
    }
  }
  return a.map((r) => r[n])
}
const dot = (a, b) => a.reduce((v, w, i) => v + w * b[i], 0)
// Exact active-set enumeration for a small fixed asset menu. Center all observations
// to minimize tracking variance. The intercept never enters the forward benchmark.
export function fitStyle(observations) {
  const p = observations[0]?.x.length,
    n = observations.length
  if (
    !p ||
    p > 8 ||
    n <= p ||
    observations.some(({ x, y }) => x.length !== p || ![...x, y].every(Number.isFinite))
  )
    throw Error('风格拟合的样本不完整')
  const center = (arr) => {
    const m = mean(arr)
    return arr.map((v) => v - m)
  }
  const y = center(observations.map((r) => r.y)),
    x = Array.from({ length: p }, (_, i) => center(observations.map((r) => r.x[i])))
  const gram = x.map((a, i) => x.map((b, j) => dot(a, b) + (i === j ? 1e-10 : 0)))
  const rhs = x.map((a) => dot(a, y))
  let best = Infinity,
    weights = null
  for (let mask = 1; mask < 1 << p; mask++) {
    const subset = x.map((_, i) => i).filter((i) => mask & (1 << i))
    const matrix = subset.map((i) => [...subset.map((j) => gram[i][j]), 1])
    matrix.push([...subset.map(() => 1), 0])
    const solution = linear(matrix, [...subset.map((i) => rhs[i]), 1])
    if (!solution) continue
    solution.pop()
    if (solution.some((w) => w < -1e-8)) continue
    const w = Array(p).fill(0)
    subset.forEach((i, k) => {
      w[i] = Math.max(0, solution[k])
    })
    const score =
      dot(
        w,
        gram.map((a) => dot(a, w)),
      ) -
      2 * dot(w, rhs)
    if (score < best) {
      best = score
      weights = w
    }
  }
  if (!weights) throw Error('风格估计未收敛')
  const total = sum(weights)
  return weights.map((w) => w / total)
}
const monthId = (date) => +date.slice(0, 4) * 12 + Number(date.slice(5, 7))
export function returnPanel(bars, monthly, end) {
  const nav = new Map(bars.filter((r) => r.date <= end && r.price > 0).map((r) => [r.date, r.price]))
  const matched = monthly.filter((r) => r.date <= end)
  let out = []
  for (let j = 1; j < matched.length; j++) {
    const current = matched[j],
      prior = matched[j - 1],
      a = nav.get(prior.date),
      b = nav.get(current.date)
    if (
      !a ||
      !b ||
      monthId(current.date) !== monthId(prior.date) + 1 ||
      current.levels.length !== styleNames.length ||
      !current.levels.every((v, k) => v > 0 && prior.levels[k] > 0)
    ) {
      out = []
      continue
    }
    out.push({
      from: prior.date,
      date: current.date,
      y: b / a - 1,
      x: current.levels.map((v, k) => v / prior.levels[k] - 1),
    })
  }
  return out
}
export function styleTrack(samples) {
  const track = []
  for (let j = windowLength + gap; j < samples.length; j++) {
    const train = samples.slice(j - windowLength - gap, j - gap),
      next = samples[j]
    const weights = fitStyle(train)
    const benchmark = dot(weights, next.x)
    const prior = track.at(-1)
    const turnover = prior?.after ? sum(weights.map((w, i) => Math.abs(w - prior.after[i]))) / 2 : null
    const after = weights.map((w, i) => (w * (1 + next.x[i])) / (1 + benchmark))
    track.push({
      trainFrom: train[0].from,
      trainThrough: train.at(-1).date,
      from: next.from,
      date: next.date,
      weights,
      after,
      turnover,
      fund: next.y,
      benchmark,
      broad: next.x[0],
      residual: next.y - benchmark,
    })
  }
  return track
}
function styleMetrics(rows) {
  if (!rows.length) return null
  const fund = rows.map((r) => r.fund),
    bench = rows.map((r) => r.benchmark),
    res = rows.map((r) => r.residual),
    broad = rows.map((r) => r.broad)
  const path = (a) => {
    let g = 1
    return a.map((x) => (g *= 1 + x))
  }
  const sd = stdev(fund),
    te = stdev(res)
  const n = rows.length,
    ci = blockInterval(res)
  return {
    from: rows[0].from,
    to: rows.at(-1).date,
    n,
    fund: compound(fund),
    benchmark: compound(bench),
    broad: compound(broad),
    edge: compound(fund) - compound(bench),
    mean: mean(res),
    ci,
    win: res.filter((x) => x > 0).length / n,
    fit: sd ? 1 - (te / sd) ** 2 : null,
    tracking: te == null ? null : te * Math.sqrt(12),
    fundDD: drawdown(path(fund)).worst,
    benchDD: drawdown(path(bench)).worst,
    negativeMonths: bench.filter((r) => r < 0).length,
    downEdge: mean(res.filter((_, i) => bench[i] < 0)),
    turnover: mean(rows.map((x) => x.turnover).filter(Number.isFinite)),
  }
}
export function styleExclusion(fund) {
  if (!fund) return '未读取到基金类别'
  if (
    fund.cash ||
    !/股票|混合/.test(fund.type) ||
    /债|货币|商品|原油|黄金|美元|海外|QDII|纳斯达克|标普|联接|FOF|REIT|ETF|指数/i.test(
      fund.type + fund.name,
    )
  )
    return '这组参照用于主动股票和混合基金，当前品种不作经理能力归因。'
  return null
}
export function styleStudy(d, bars, monthly) {
  const skip = styleExclusion(d.fund)
  if (skip) return { error: skip }
  const observations = returnPanel(bars, monthly, d.timing.date)
  const required = windowLength + gap + 12
  if (observations.length < required)
    return {
      error:
        '需要至少 ' +
        required +
        ' 个月连续对齐的净值和风格数据，目前有 ' +
        observations.length +
        ' 个月。',
    }
  if (Date.parse(d.timing.date) - Date.parse(observations.at(-1).date) > 47 * 86400000)
    return { error: '参照序列尚未更新至近期，请先刷新策略数据。' }
  const track = styleTrack(observations)
  const all = styleMetrics(track),
    tenure = d.team?.current?.start
  const team = tenure ? styleMetrics(track.filter((r) => r.trainFrom >= tenure)) : null
  const recent = track.at(-1),
    stats = team?.n >= 24 ? team : all
  const within = stats === team
  const robust = stats.n >= 24 && stats.fit != null && stats.fit >= 0.5
  const statement = !robust
    ? '风格解释力或检验期不足，暂不判断超额'
    : stats.ci?.[0] > 0
      ? '在当前参照下有正向剩余，继续核对行业暴露和费用'
      : stats.ci?.[1] < 0
        ? '在当前参照下持续落后，复核持有成本和风格变化'
        : '尚不能确认稳定超额'
  const series = track.map((r) => ({
    date: r.date,
    from: r.from,
    trainThrough: r.trainThrough,
    fund: r.fund,
    benchmark: r.benchmark,
    residual: r.residual,
    weights: r.weights,
  }))
  return {
    all,
    team,
    within,
    statement,
    tenure,
    styleNames,
    windowLength,
    gap,
    series,
    last: {
      from: recent.trainFrom,
      to: recent.trainThrough,
      applied: recent.date,
      weights: recent.weights,
    },
    caveat: '权重是净值联动的统计拟合，不能当成真实持仓。遗漏风格、基金费用及价格时差都能产生剩余。',
  }
}
export function styleBrief(style) {
  if (!style || style.error) return style
  const s = style.within ? style.team : style.all
  return {
    scope: style.within ? '现任团队内的训练及检验' : '基金整体，不能归因给现任团队',
    method: '只使用过去 24 月拟合，隔 1 月再检验',
    from: s.from,
    to: s.to,
    months: s.n,
    cumulativeFundPct: round(s.fund * 100, 2),
    cumulativeReferencePct: round(s.benchmark * 100, 2),
    monthlyGapPct: round(s.mean * 100, 3),
    gapIntervalPct: s.ci?.map((x) => round(x * 100, 3)),
    explainedVariance: s.fit == null ? null : round(s.fit, 3),
    assessment: style.statement,
    caveat: style.caveat,
  }
}
