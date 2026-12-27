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
