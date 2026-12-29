import { protocol as spec } from './protocol.mjs'
import { mean, correlation, midranks } from './stats.mjs'

export function series(dates, bars, market = null) {
  const n = dates.length,
    chain = new Float64Array(n),
    close = new Float64Array(n),
    returns = new Float64Array(n),
    valid = new Uint8Array(n),
    age = new Uint16Array(n),
    seen = new Uint16Array(n),
    excess = new Float64Array(n)
  let j = 0,
    last = 0,
    raw = 0,
    count = 0,
    gap = 0
  for (let i = 0; i < n; i++) {
    const date = dates[i]
    while (j < bars.length && bars[j][0] < date) j++
    let r = 0
    if (bars[j]?.[0] === date) {
      const [, p, c, v] = bars[j++]
      if (!(p > 0 && c > 0 && Number.isFinite(p) && Number.isFinite(c)))
        throw Error('无效收盘值 ' + date)
      if (last > 0) r = p / last - 1
      last = p
      raw = c
      if (v > 0) {
        valid[i] = 1
        count++
      }
    }
    gap = valid[i] ? 0 : gap + 1
    chain[i] = last
    close[i] = raw
    returns[i] = r
    seen[i] = count
    age[i] = gap
    excess[i] = valid[i] && market ? r - market.returns[i] : NaN
  }
  return { chain, close, returns, valid, age, seen, excess }
}
export function linkedGroup(item, groups, i, span = spec.groupWindow) {
  let group = null,
    fit = -Infinity
  for (const [name, proxy] of Object.entries(groups)) {
    const f = correlation(item.excess, proxy.excess, i - span + 1, i + 1)
    if (f != null && f > fit) {
      group = name
      fit = f
    }
  }
  return group ? { group, fit } : { group: '未归类', fit: null }
}
export function priceFactors(item, groups, i) {
  if (!item || !item.valid[i]) return { block: '信号日停牌或无成交' }
  const start = i - spec.priceHistory,
    stop = i - spec.skip
  if (
    start < 0 ||
    !item.chain[start] ||
    item.age[start] > 5 ||
    item.age[stop] > 5 ||
    item.seen[i] - item.seen[start] < 230
  )
    return { block: '近 252 日有效价格不足' }
  let down = 0
  for (let k = i + 1 - spec.riskWindow; k <= i; k++) down += Math.min(item.returns[k], 0) ** 2
  const group = linkedGroup(item, groups, i)
  return {
    ...group,
    momentum: item.chain[stop] / item.chain[start] - 1,
    downside: Math.sqrt((down / spec.riskWindow) * 252),
  }
}
export function valueFactors(v, item, cutIndex, group) {
  if (!v) return { veto: '估值缺失' }
  if (!item?.valid[cutIndex] || !(v.close > 0) || Math.abs(item.close[cutIndex] - v.close) > 0.00501)
    return { veto: '估值日收盘无法核对' }
  const cashNeutral = group === '金融地产'
  const { pe, pb, pcf } = v
  const extra = { verified: true, cashNeutral }
  if (!(pe > 0)) return { ...extra, veto: pe != null ? '滚动利润非正' : '市盈率缺失' }
  if (!(pb > 0)) return { ...extra, veto: pb != null ? '净资产非正' : '市净率缺失' }
  if (!cashNeutral && !(pcf > 0))
    return { ...extra, veto: pcf != null ? '经营现金流非正' : '市现率缺失' }
  return {
    ...extra,
    profitability: pb / pe,
    conversion: cashNeutral ? null : pe / pcf,
    earningsYield: 1 / pe,
  }
}
export function relativeRanks(rows, key) {
  const data = rows.filter((r) => Number.isFinite(r[key]))
  const overall = midranks(data.map((r) => r[key]))
  const grouped = Map.groupBy(data, (r) => r.group)
  const bySymbol = new Map()
  data.forEach((r, j) => bySymbol.set(r.symbol, overall[j]))
  for (const bucket of grouped.values()) {
    if (bucket.length < spec.minGroup) continue
    const sector = midranks(bucket.map((r) => r[key]))
    bucket.forEach((r, j) => bySymbol.set(r.symbol, (bySymbol.get(r.symbol) + sector[j]) / 2))
  }
  return bySymbol
}
export function scoreRows(rows) {
  const eligible = rows.filter((r) => !r.block && !r.veto)
  const [roe, cash, mom, value, risk] = [
    'profitability',
    'conversion',
    'momentum',
    'earningsYield',
    'downside',
  ].map((key) => relativeRanks(eligible, key))
  for (const row of eligible) {
    const s = row.symbol
    const q = (2 * roe.get(s) + (cash.get(s) ?? 0.5)) / 3,
      m = mom.get(s),
      v = value.get(s),
      d = 1 - risk.get(s)
    row.factors = { quality: q, momentum: m, value: v, safety: d }
    row.score = q * spec.quality + m * spec.momentum + v * spec.value + d * spec.safety
    row.quality = q
    row.exQuality = (m * spec.momentum + v * spec.value + d * spec.safety) / (1 - spec.quality)
    if (!Number.isFinite(row.score)) throw Error('因子不完整 ' + s)
  }
  return eligible
}
function descending(key) {
  return (a, b) => b[key] - a[key] || a.symbol.localeCompare(b.symbol)
}
export function top(rows, key = 'score', cap = spec.groupLimit) {
  const chosen = [],
    counts = new Map()
  for (const row of [...rows].sort(descending(key))) {
    const count = counts.get(row.group) || 0
    if (count >= cap) continue
    chosen.push(row)
    counts.set(row.group, count + 1)
    if (chosen.length === spec.capacity) break
  }
  return chosen
}
function allocation(rows, size = spec.capacity) {
  return Object.fromEntries(rows.map((r) => [r.symbol, 1 / size]))
}
export function buildTargets(rows) {
  const eligible = scoreRows(rows).sort(descending('score'))
  const observed = rows.filter((r) => !r.block)
  const selected = top(eligible)
  const comparables = Map.groupBy(observed, (r) => r.group),
    byStyle = Map.groupBy(selected, (r) => r.group)
  const matched = {}
  for (const [g, subset] of byStyle) {
    const bucket = comparables.get(g)
    for (const r of bucket) matched[r.symbol] = subset.length / spec.capacity / bucket.length
  }
  const simple = top(observed, 'momentum', Infinity)
  const targets = {
    primary: allocation(selected),
    equal: allocation(
      rows.filter((r) => r.hasPrice),
      rows.filter((r) => r.hasPrice).length,
    ),
    tracker: { sh510300: 1 },
    index: { H00300: 1 },
    simple: allocation(simple),
    quality: allocation(top(eligible, 'quality')),
    matched,
    uncapped: allocation(top(eligible, 'score', Infinity)),
    exQuality: allocation(top(eligible, 'exQuality')),
  }
  const groupCount = new Map()
  for (const [j, r] of eligible.entries()) {
    r.rank = j + 1
    r.selected = !!targets.primary[r.symbol]
    const g = byStyle.get(r.group) || []
    const boundary =
      g.length >= spec.groupLimit ? g.at(-1) : selected.length === spec.capacity ? selected.at(-1) : null
    r.styleRank = (groupCount.get(r.group) || 0) + 1
    groupCount.set(r.group, r.styleRank)
    r.limited = !r.selected && r.rank <= spec.capacity && g.length >= spec.groupLimit
    r.cutoff = boundary?.score ?? null
    r.peer = boundary?.symbol ?? null
    r.bucket = Math.floor((j / eligible.length) * 5) + 1
  }
  return { targets, eligible, selected }
}
export function signalSlice({ dates, stocks, groups }, slot, members, values) {
  const { i, cut, signalDate } = slot
  const c = dates.indexOf(cut)
  if (
    i < spec.priceHistory ||
    dates[i] !== signalDate ||
    c !== i - 1 ||
    values.cut !== cut ||
    values.signalDate !== signalDate
  )
    throw Error('信号与估值时点未对齐')
  const rows = members.map((symbol) => {
    const item = stocks[symbol],
      v = values.data[symbol]
    const factors = priceFactors(item, groups, i)
    const fundamentals = valueFactors(v, item, c, factors.group)
    return {
      symbol,
      name: v?.name || symbol,
      hasPrice: !!item?.valid[i],
      close: item?.valid[i] ? item.close[i] : null,
      values: v,
      ...factors,
      ...fundamentals,
    }
  })
  const { targets, eligible, selected } = buildTargets(rows)
  const ratio = (key) => rows.filter((r) => r[key]).length / rows.length
  const prices = ratio('hasPrice'),
    valuation = ratio('verified')
  const quality = {
    prices,
    valuation,
    eligible: eligible.length,
    chosen: selected.length,
    total: rows.length,
    groups: new Set(selected.map((r) => r.group)).size,
    pass:
      valuation >= spec.minValuationCoverage &&
      prices >= spec.minQuoteCoverage &&
      selected.length === spec.capacity,
  }
  const trends = Object.keys(groups).map((group) => {
    const a = rows.filter((r) => r.group === group && r.factors)
    return {
      group,
      count: a.length,
      selected: a.filter((r) => r.selected).length,
      momentum: mean(a.map((r) => r.momentum)),
    }
  })
  return { ...slot, targets, rows, quality, trends }
}
