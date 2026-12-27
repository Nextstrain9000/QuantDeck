export const strategies = {
  ma: '双均线趋势',
  rsi: 'RSI 均值回归',
  breakout: '通道突破',
  hold: '买入持有',
}
export const defaults = {
  kind: 'ma',
  fast: 10,
  slow: 30,
  capital: 100000,
  fee: 5,
  allocation: 90,
  stop: 8,
  days: 252,
}
export const sum = (xs) => xs.reduce((a, b) => a + b, 0)
export const avg = (xs) => (xs.length ? sum(xs) / xs.length : 0)
export function stats(prices, rf = 0.02, annual = 252) {
  const n = Math.max(0, prices.length - 1)
  const returns = prices.slice(1).map((p, i) => p / prices[i] - 1)
  const excess = avg(returns) - (Math.pow(1 + rf, 1 / annual) - 1)
  const mean = avg(returns)
  const volatility = n > 1 ? Math.sqrt(sum(returns.map((r) => (r - mean) ** 2)) / (n - 1)) : 0
  const downside = Math.sqrt(avg(returns.map((r) => Math.min(0, r - mean + excess) ** 2)))
  let peak = 0,
    dd = 0
  const drawdowns = prices.map((p) => {
    peak = Math.max(p, peak)
    const d = peak ? p / peak - 1 : 0
    dd = Math.min(dd, d)
    return d * 100
  })
  const ratio = n > 0 ? prices[n] / prices[0] : 1
  return {
    roi: (ratio - 1) * 100,
    cagr: n > 0 ? (ratio ** (annual / n) - 1) * 100 : 0,
    dd: dd * 100,
    vol: volatility * Math.sqrt(annual) * 100,
    sharpe: volatility > 1e-12 ? (excess / volatility) * Math.sqrt(annual) : null,
    sortino: downside > 1e-12 ? (excess / downside) * Math.sqrt(annual) : null,
    drawdowns,
    n,
  }
}
export function rsi(prices, length = 14) {
  const p = prices.slice(-length - 1)
  let up = 0,
    down = 0
  for (let i = 1; i < p.length; i++) {
    const change = p[i] - p[i - 1]
    up += Math.max(0, change)
    down += Math.max(0, -change)
  }
  return up + down ? (100 * up) / (up + down) : 50
}
// All prices given to this function must already be known at signal time.
export function signal(prices, config, entry = 0) {
  const { fast, slow, kind, stop } = config
  const current = prices.at(-1)
  if (entry && stop > 0 && current <= entry * (1 - stop / 100)) return 'sell'
  if (kind === 'hold') return entry ? 'wait' : 'buy'
  if (prices.length <= slow) return 'wait'
  let enter, exit
  if (kind === 'ma') {
    const delta = avg(prices.slice(-fast)) - avg(prices.slice(-slow))
    enter = delta > 0
    exit = delta < 0
  } else if (kind === 'rsi') {
    const s = rsi(prices, fast)
    enter = s < 30
    exit = s > 70
  } else {
    enter = current > Math.max(...prices.slice(-slow - 1, -1))
    exit = current < Math.min(...prices.slice(-fast - 1, -1))
  }
  return entry ? (exit ? 'sell' : 'wait') : enter ? 'buy' : 'wait'
}
export function initBook(capital) {
  return { cash: capital, qty: 0, entry: 0, trades: [], value: capital, action: 'wait', date: '' }
}
export function step(book, config, history, bar) {
  const rate = config.fee / 10000
  const action = signal(history, config, book.entry)
  const { date, price } = bar
  if (action === 'buy') {
    const qty = (book.cash * (config.allocation / 100)) / (price * (1 + rate))
    book.qty = qty
    book.entry = price
    book.cash -= qty * price * (1 + rate)
    book.trades.push({ date, action, price, qty, fee: price * qty * rate })
  } else if (action === 'sell') {
    const qty = book.qty
    book.cash += qty * price * (1 - rate)
    book.trades.push({
      date,
      action,
      price,
      qty,
      fee: price * qty * rate,
      pnl: qty * (price * (1 - rate) - book.entry * (1 + rate)),
    })
    book.qty = 0
    book.entry = 0
  }
  book.value = book.cash + book.qty * price
  book.date = date
  book.action = signal([...history, price], config, book.entry)
  return book
}
export function backtest(bars, config) {
  if (config.fast >= config.slow || bars.length < config.slow + 3)
    throw Error('样本不足或短周期不小于长周期')
  const start = Math.max(config.slow, bars.length - 1 - config.days)
  const history = bars.slice(0, start + 1).map((b) => b.price)
  const book = initBook(config.capital)
  const values = [config.capital]
  for (const bar of bars.slice(start + 1)) {
    step(book, config, history, bar)
    history.push(bar.price)
    values.push(book.value)
  }
  const base = bars.slice(start).map((b) => b.price)
  const closed = book.trades.filter((t) => t.action === 'sell')
  return {
    ...book,
    stats: stats(values),
    baseStats: stats(base),
    values,
    base,
    dates: bars.slice(start).map((b) => b.date),
    win: closed.length ? (100 * closed.filter((t) => t.pnl > 0).length) / closed.length : null,
  }
}
export const operators = { above: '价格 ≥', below: '价格 ≤', rise: '涨跌幅 ≥ (%)', fall: '涨跌幅 ≤ (%)' }
export function matchRule(rule, quote) {
  const n = rule.threshold
  return {
    above: quote.price >= n,
    below: quote.price <= n,
    rise: quote.change >= n,
    fall: quote.change <= n,
  }[rule.op]
}
