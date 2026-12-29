import { conflict } from './proof.mjs'
import { quantile, round } from './lab/stats.mjs'
const annual = (start, stop, years) => (start > 0 && stop > 0 ? (stop / start) ** (1 / years) - 1 : null)
const valid = (n) => Number.isFinite(n) && n > 0
export function priceRequirements(lens, years = 3, hurdle = 0.08) {
  if (!lens || lens.error) return null
  if (![1, 3, 5].includes(years) || !Number.isFinite(hurdle) || hurdle < 0 || hurdle > 0.3)
    throw Error('期限或回报假设超出范围')
  const scenario = (multiple) => {
    const needed = (lens.cap * (1 + hurdle) ** years) / multiple
    const growth = lens.turnaround ? null : annual(lens.base, needed, years)
    const recurringGrowth = lens.turnaround ? null : annual(lens.recurring, needed, years)
    const gap = lens.recurring != null ? needed - lens.recurring : null
    return { multiple, needed, growth, recurringGrowth, gap }
  }
  const cases = lens.exits.map(scenario)
  const fixed = !lens.turnaround && lens.multiple > 0 ? scenario(lens.multiple) : null
  const compression = fixed ? scenario(lens.multiple * 0.7) : null
  return { years, hurdle, cases, central: cases[1], fixed, compression }
}
function referenceGrowth(records) {
  const points = []
  for (const x of records) {
    const other = records.find((y) => y.period === String(+x.period.slice(0, 4) - 3) + x.period.slice(4))
    if (x.adjusted > 0 && other?.adjusted > 0) {
      points.push({ from: other.period, to: x.period, growth: annual(other.adjusted, x.adjusted, 3) })
    }
  }
  return points
}
export function valuationStudy(d, history, archive, filing, proof = null) {
  const f = d.reports?.[0],
    last = history?.at(-1)
  if (!f || f.stale || !last) return { error: '需要近期财报和历史估值才能推算。' }
  if (proof?.state === 'later') return { error: '公告披露晚于行情观察日，暂停估值推算。' }
  if (conflict({ filing, proof })) return { error: '公告与行情财报数据不一致，暂停估值推算。' }
  if (
    last.date > d.timing.date ||
    Date.parse(d.timing.date) - Date.parse(last.date) > 5 * 86400000 ||
    !valid(last.cap) ||
    !valid(last.close) ||
    !valid(last.shares) ||
    Math.abs(last.cap / last.shares / last.close - 1) > 0.015
  )
    return { error: '市值、股本或估值日期无法核对，暂停推算。' }
  if (
    d.quoteDate?.slice(0, 10) === last.date &&
    valid(d.price) &&
    Math.abs(d.price / last.close - 1) > 0.01
  )
    return { error: '同日收盘价格不一致，暂停推算。' }
  const metric = f.bank ? 'pb' : 'pe'
  const monthly = new Map()
  for (const row of history) {
    if (row.date.slice(0, 7) >= last.date.slice(0, 7)) continue
    monthly.set(row.date.slice(0, 7), row)
  }
  const sample = [...monthly.values()].slice(-60)
  const values = sample.map((x) => x[metric]).filter(valid)
  const ttm = d.bridge?.ttm
  const reported = ttm?.profit
  const recurring = f.bank ? null : ttm?.adjusted
  const base = f.bank ? last.cap / last.pb : reported
  if (last.date < f.notice) return { error: '最新估值早于报告披露日，等待日期对齐。' }
  if (f.bank && !valid(last.pb)) return { error: '净资产或市净率无效，暂停推算。' }
  if (!f.bank && (!Number.isFinite(reported) || !Number.isFinite(recurring)))
    return { error: '缺少一整年归母或扣非利润，先补齐报告。' }
  if (
    !f.bank &&
    last.pe &&
    Math.abs(last.cap / last.pe - reported) > Math.max(1e6, 0.05 * Math.abs(reported))
  )
    return { error: '市值与滚动归母利润口径不同，先复核股本或财报。' }
  const turnaround =
    !f.bank && (!(reported > 0) || !(recurring > 0) || !(f.adjusted > 0) || !(last.pe > 0))
  const historical = !turnaround && values.length >= 36 && values.length >= sample.length * 0.75
  const exits = historical
    ? [0.25, 0.5, 0.75].map((q) => round(quantile(values, q), 4))
    : f.bank
      ? [0.6, 1, 1.4]
      : [10, 15, 20]
  const historyGrowth = f.bank ? [] : referenceGrowth(archive?.series || [])
  const growth = historyGrowth.map((x) => x.growth)
  const curr = last[metric]
  const result = {
    date: last.date,
    period: f.period,
    metric: f.bank ? 'PB' : 'PE',
    bank: !!f.bank,
    turnaround,
    base,
    recurring,
    cash: f.bank ? null : ttm.operating,
    free: f.bank ? null : ttm.free,
    cap: last.cap,
    price: last.close,
    multiple: curr,
    exits,
    historical,
    sample: sample.length,
    positive: values.length,
    first: sample[0]?.date || null,
    last: sample.at(-1)?.date || null,
    percentile:
      historical && valid(curr) ? values.filter((x) => x <= curr).length / values.length : null,
    growthCount: growth.length,
    typicalGrowth: growth.length >= 3 ? quantile(growth, 0.5) : null,
    historyGrowth,
    source: '东方财富 · 历史估值与定期报告',
  }
  return { ...result, defaults: priceRequirements(result) }
}
export function valuationBrief(lens) {
  if (!lens || lens.error) return lens
  const c = lens.defaults
  return {
    date: lens.date,
    period: lens.period,
    metric: lens.metric,
    price: lens.price,
    capCNY: lens.cap,
    currentMultiple: lens.multiple,
    scenarioOnly: true,
    basis: lens.bank ? '期末净资产' : '年归母利润',
    years: c.years,
    annualPriceHurdlePct: c.hurdle * 100,
    multipleSource: lens.historical ? '公司已结束月份正倍数四分位' : '假设，不是估值预测',
    terminalMultiple: c.central.multiple,
    compressionCagrPct: c.compression?.growth == null ? null : round(c.compression.growth * 100, 2),
    compressionAssumption: c.compression ? '期末倍数较当前低 30%' : undefined,
    requiredCNY: Math.round(c.central.needed),
    requiredCagrPct: c.central.growth == null ? null : round(c.central.growth * 100, 2),
    recurringGapCNY: c.central.gap == null ? null : Math.round(c.central.gap),
    turnaround: lens.turnaround,
    limits: '不计分红、稀释及费用，亏损时只看扭亏门槛，不提供目标价。',
  }
}

// Translate a deliberately chosen earnings/book scenario into a reproducible
// observation ceiling. Historical P/E uses reported earnings, so using the
// smaller of reported and recurring earnings is an explicit conservative proxy.
export function observationCap(lens, { years, hurdle, growth, exit, buffer }) {
  if (!lens || lens.error || lens.turnaround || !lens.historical) return null
  if (
    ![1, 3, 5].includes(years) ||
    !['low', 'median'].includes(exit) ||
    !Number.isFinite(growth) ||
    growth < -0.2 ||
    growth > 0.3 ||
    !Number.isFinite(hurdle) ||
    hurdle < 0 ||
    hurdle > 0.3 ||
    !Number.isFinite(buffer) ||
    buffer < 0 ||
    buffer > 0.4
  )
    throw Error('观察价假设无效')
  const base = lens.bank ? lens.base : Math.min(lens.base, lens.recurring)
  const multiple = lens.exits[exit === 'low' ? 0 : 1]
  const shares = lens.cap / lens.price
  if (![shares, lens.price, lens.cap, multiple, base].every(valid)) return null
  const future = base * (1 + growth) ** years
  const raw = ((future / shares) * multiple) / (1 + hurdle) ** years
  const limit = Math.floor((raw * (1 - buffer) + 1e-10) * 100) / 100
  if (!valid(limit) || limit > 1e8) return null
  return {
    years,
    hurdle,
    growth,
    exit,
    buffer,
    period: lens.period,
    date: lens.date,
    metric: lens.metric,
    source: lens.bank ? '隐含期末净资产' : '滚动归母与扣非孰低',
    base,
    shares,
    multiple,
    future,
    raw: round(raw, 4),
    limit,
    change: round((limit / lens.price - 1) * 100, 3),
    stressed: round(limit * 0.7, 2),
  }
}
export function capExplanation(cap) {
  if (!cap) return ''
  return (
    cap.date +
    ' 按' +
    cap.source +
    ' ' +
    (cap.base / 1e8).toFixed(2) +
    ' 亿元，假设年化变化 ' +
    round(cap.growth * 100, 2) +
    '%，' +
    cap.years +
    ' 年后 ' +
    cap.metric +
    ' 为 ' +
    cap.multiple +
    ' 倍，要求价格年化 ' +
    round(cap.hurdle * 100, 2) +
    '%，再留 ' +
    round(cap.buffer * 100, 2) +
    '% 余量，上限 ' +
    cap.limit +
    ' 元。股本不变，不含分红和费用，只作观察条件。'
  )
}

export function sameCap(a, b) {
  return (
    !!a &&
    !!b &&
    [
      'date',
      'period',
      'limit',
      'metric',
      'base',
      'shares',
      'multiple',
      'growth',
      'exit',
      'buffer',
      'hurdle',
      'years',
    ].every((key) => a[key] === b[key])
  )
}
