import { protocol as spec } from './protocol.mjs'
import { sum } from './stats.mjs'

// Effective on the listing date of the new unrestricted shares, not the initial proposal.
export const exchanges = [
  { date: '2025-03-17', from: 'sh600837', to: 'sh601211', ratio: 0.62 },
  { date: '2025-09-16', from: 'sh601989', to: 'sh600150', ratio: 0.1339 },
  { date: '2026-10-29', from: 'sh601059', to: 'sh601995', ratio: 0.521 },
]
const tiny = 1e-12
export const valueOf = (book) => book.cash + sum(Object.values(book.hold))
export const emptyBook = () => ({ cash: 1, hold: {}, pending: {} })
export function reason(series, symbol, i, side, date) {
  if (!series?.valid[i]) return '缺价或停牌'
  if (!/^(sh6|sz[03])/.test(symbol)) return null
  const band =
    symbol.startsWith('sh68') || (symbol.startsWith('sz30') && date >= '2020-08-24') ? 0.195 : 0.095
  if (side === 'buy' && series.returns[i] >= band) return '接近涨停'
  if (side === 'sell' && series.returns[i] <= -band) return '接近跌停'
  return null
}
const add = (obj, key, v) => (obj[key] = (obj[key] || 0) + v)
function sell(book, log, s, amount, rate) {
  if (!(amount > tiny)) return
  if (amount > book.hold[s] + tiny) throw Error('卖出量超出可用权重')
  book.cash += amount * (1 - rate)
  book.hold[s] -= amount
  if (book.hold[s] < tiny) delete book.hold[s]
  log.sale += amount
  log.cost += amount * rate
}
function buy(book, log, s, amount, rate) {
  if (!(amount > tiny)) return
  book.cash -= amount * (1 + rate)
  add(book.hold, s, amount)
  log.buy += amount
  log.cost += amount * rate
}
function bookCheck(book) {
  if (
    book.cash < -1e-9 ||
    !Number.isFinite(book.cash) ||
    Object.values(book.hold).some((v) => !(v > 0) || !Number.isFinite(v))
  )
    throw Error('权重核算失败')
}
export function rebalance(book, targets, market, i, costFactor = 1) {
  const { stocks, dates } = market,
    date = dates[i]
  const base = valueOf(book)
  const log = {
    base,
    sale: 0,
    buy: 0,
    cost: 0,
    blocked: [],
    retried: 0,
    converted: [],
    stale: 0,
    profit: {},
    maxGap: 0,
  }
  if (
    sum(Object.values(targets)) > 1 + tiny ||
    Object.values(targets).some((w) => !Number.isFinite(w) || w < 0)
  )
    throw Error('无效研究权重')
  // Pending reductions are replaced by the new decision at every rebalance.
  book.pending = {}
  const rate = spec.buyFee * costFactor
  for (const s of Object.keys(book.hold)) {
    const amount = book.hold[s] - (targets[s] || 0) * base
    if (amount <= tiny) continue
    const why = reason(stocks[s], s, i, 'sell', date)
    if (why) {
      book.pending[s] = amount / book.hold[s]
      log.blocked.push({ symbol: s, side: 'sell', why, weight: amount / base })
    } else sell(book, log, s, amount, spec.sellFee * costFactor)
  }
  const wants = {}
  for (const [s, w] of Object.entries(targets)) {
    const amount = w * base - (book.hold[s] || 0)
    if (amount <= tiny) continue
    const why = reason(stocks[s], s, i, 'buy', date)
    if (why) log.blocked.push({ symbol: s, side: 'buy', why, weight: amount / base })
    else wants[s] = amount
  }
  // Pro-rate buys after deducting costs and locked positions. No borrowing or name substitution.
  const total = sum(Object.values(wants))
  const scale = total ? Math.min(1, Math.max(0, book.cash) / (total * (1 + rate))) : 0
  for (const [s, w] of Object.entries(wants)) buy(book, log, s, w * scale, rate)
  log.idle = Math.max(0, book.cash) / base
  log.invested = Object.keys(book.hold).length
  bookCheck(book)
  return log
}

function advance(book, market, j, log, costFactor) {
  const { dates, stocks, actions } = market,
    date = dates[j]
  for (const s of Object.keys(book.hold)) {
    const item = stocks[s]
    if (!item?.chain[j]) throw Error('持有期间缺少可估价格 ' + s + ' ' + date)
    if (!item.valid[j]) {
      log.stale++
      log.maxGap = Math.max(log.maxGap, item.age[j])
    }
    const change = book.hold[s] * item.returns[j]
    add(log.profit, s, change)
    book.hold[s] += change
  }
  for (const action of actions?.[date] || []) {
    const { from, to, ratio } = action
    const carry = book.hold[from]
    if (!carry) continue
    const price = stocks[to]?.close[j],
      old = stocks[from]?.close[j - 1]
    if (!(price > 0 && old > 0 && stocks[to].valid[j])) throw Error('需要核对换股日期 ' + date)
    const newValue = (carry * ratio * price) / old
    add(log.profit, from, newValue - carry)
    delete book.hold[from]
    delete book.pending[from]
    const pending = (book.hold[to] || 0) * (book.pending[to] || 0)
    add(book.hold, to, newValue)
    // A delisted symbol is no longer a valid target. Exit the delivered shares when liquid.
    book.pending[to] = (pending + newValue) / book.hold[to]
    log.converted.push({ date, from, to, ratio })
  }
  for (const [s, share] of Object.entries(book.pending)) {
    if (reason(stocks[s], s, j, 'sell', date)) continue
    sell(book, log, s, book.hold[s] * share, spec.sellFee * costFactor)
    delete book.pending[s]
    log.retried++
  }
  bookCheck(book)
}

export function simulatePeriod(book, market, targets, start, stop, costFactor = 1, detail = false) {
  if (!(start >= 0 && start < stop && stop < market.dates.length)) throw Error('回放时间无效')
  const log = rebalance(book, targets, market, start, costFactor)
  const path = [valueOf(book) / log.base]
  const weights = detail
    ? Object.fromEntries(Object.entries(book.hold).map(([s, w]) => [s, w / log.base]))
    : null
  for (let j = start + 1; j <= stop; j++) {
    advance(book, market, j, log, costFactor)
    path.push(valueOf(book) / log.base)
  }
  const gain = path.at(-1) - 1,
    cost = log.cost / log.base
  if (Math.abs(gain + cost - sum(Object.values(log.profit)) / log.base) > 2e-9)
    throw Error('归因和净回报无法核平')
  const contribution = detail
    ? Object.fromEntries(Object.entries(log.profit).map(([s, v]) => [s, v / log.base]))
    : null
  return {
    gain,
    path,
    cost,
    turnover: (log.buy + log.sale) / 2 / log.base,
    bought: log.buy / log.base,
    sold: log.sale / log.base,
    weights,
    contribution,
    blocked: log.blocked,
    converted: log.converted,
    retried: log.retried,
    stale: log.stale,
    maxGap: log.maxGap,
    idle: log.idle,
    invested: log.invested,
  }
}
export function simulate(
  market,
  slices,
  { variant = 'primary', delay = 1, costFactor = 1, detail = false } = {},
) {
  const book = emptyBook(),
    periods = []
  for (let j = 0; j + 1 < slices.length; j++) {
    const slot = slices[j],
      start = slot.i + delay,
      stop = slices[j + 1].i + delay
    if (stop >= market.dates.length) break
    const result = simulatePeriod(book, market, slot.targets[variant], start, stop, costFactor, detail)
    periods.push({
      ...result,
      start: market.dates[start],
      stop: market.dates[stop],
      signalDate: slot.signalDate,
    })
  }
  return periods
}
