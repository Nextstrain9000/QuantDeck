import { round } from './rank.mjs'

function normalize(code, market) {
  if (!code) return ''
  if (/^\d{5}$/.test(code) && market === '116') return 'hk' + code
  if (/^\d{6}$/.test(code) && ['1', '0'].includes(market)) {
    if (/^[489]/.test(code)) return 'bj' + code
    if (market === '1' && /^6/.test(code)) return 'sh' + code
    if (market === '0' && /^[03]/.test(code)) return 'sz' + code
  }
  return ''
}
const total = (xs) => round(xs.reduce((v, x) => v + x.weight, 0))
const isPeriod = (date) => /^\d{4}-(03-31|06-30|09-30|12-31)$/.test(date)
export function parseHoldings(data, symbol, today) {
  if (!data?.Success || !/^f\d{6}$/.test(symbol) || !isPeriod(data.Expansion) || data.Expansion > today)
    return null
  const raw = data.Datas?.fundStocks
  if (!Array.isArray(raw) || !raw.length) return null
  const seen = new Set(),
    stocks = [],
    groups = new Map()
  for (const x of raw.slice(0, 10)) {
    const code = String(x.GPDM || ''),
      market = String(x.NEWTEXCH ?? ''),
      id = market + '.' + code
    const weight = Number(x.JZBL)
    if (!market || !code || seen.has(id) || !x.GPJC || !(weight > 0 && weight <= 100)) return null
    seen.add(id)
    const sector = x.INDEXNAME && x.INDEXNAME !== '--' ? x.INDEXNAME : ''
    const stock = { id, code, symbol: normalize(code, market), name: x.GPJC, weight, sector }
    stocks.push(stock)
    if (sector) groups.set(sector, round((groups.get(sector) || 0) + weight))
  }
  stocks.sort((a, b) => b.weight - a.weight)
  const cover = total(stocks)
  if (cover > 100.1) return null
  const sectors = [...groups]
    .map(([name, weight]) => ({ name, weight }))
    .sort((a, b) => b.weight - a.weight)
  return {
    symbol,
    date: data.Expansion,
    stocks,
    sectors,
    cover,
    top3: total(stocks.slice(0, 3)),
    old: Date.parse(today) - Date.parse(data.Expansion) > 180 * 86400000,
  }
}
// Compare only the exact same instrument and share class, at the same
// reporting date. Unknown holdings make this a disclosed lower bound.
export function commonPositions(left, right) {
  if (!left || !right || left.symbol === right.symbol || left.date !== right.date) return null
  const mutual = []
  for (const stock of left.stocks) {
    const other = right.stocks.find((x) => x.id === stock.id)
    if (other)
      mutual.push({
        name: stock.name,
        code: stock.code,
        weight: Math.min(stock.weight, other.weight),
        left: stock.weight,
        right: other.weight,
      })
  }
  return {
    a: left.symbol,
    b: right.symbol,
    date: left.date,
    overlap: total(mutual),
    old: left.old || right.old,
    mutual: mutual.sort((a, b) => b.weight - a.weight),
  }
}
export function priorPositions(current, prior) {
  if (
    !current ||
    !prior ||
    prior.date >= current.date ||
    Date.parse(current.date) - Date.parse(prior.date) > 94 * 86400000 ||
    !isPeriod(prior.date)
  )
    return null
  const rows = prior.stocks
  if (
    current.stocks.length !== 10 ||
    rows.length !== 10 ||
    new Set(rows.map((r) => r.id)).size !== 10 ||
    total(rows) > 100.1
  )
    return null
  const changes = current.stocks.map((x) => {
    const old = rows.find((t) => t.id === x.id)
    return {
      id: x.id,
      name: x.name,
      previous: old?.weight ?? null,
      delta: old ? round(x.weight - old.weight) : null,
    }
  })
  return {
    date: prior.date,
    changes,
    cover: total(rows),
    diff: round(current.cover - total(rows)),
    newNames: changes.filter((c) => c.previous == null).map((c) => c.name),
    absent: rows.filter((row) => !current.stocks.some((x) => x.id === row.id)).map((x) => x.name),
  }
}
export function compactPositions(p) {
  if (!p) return
  return {
    asOf: p.date,
    over180DaysOld: p.old,
    count: p.stocks.length,
    weightPct: p.cover,
    top3Pct: p.top3,
    topNames: p.stocks.slice(0, 3).map(({ name, weight }) => [name, weight]),
    sectors: p.sectors.slice(0, 3),
    previous: p.prior
      ? { date: p.prior.date, changeInTop10Points: p.prior.diff, enteredTop10: p.prior.newNames }
      : null,
    scope: '已披露重仓股占基金净值的比例，不能当作实时持仓或完整行业配置。权重变化不等同于主动交易。',
  }
}
