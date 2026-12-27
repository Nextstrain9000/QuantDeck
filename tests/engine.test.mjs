import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stats, rsi, signal, backtest, defaults, matchRule, initBook, step } from '../shared/engine.mjs'
import { norm, currency } from '../shared/symbol.mjs'
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b)
const bars = (xs) => xs.map((price, i) => ({ date: 'D' + i, price }))
test('return, sample variance, downside deviation and peak-to-trough drawdown', () => {
  const s = stats([100, 110, 88, 96.8], 0, 3)
  near(s.roi, -3.2)
  near(s.dd, -20)
  near(s.vol, 30)
  near(s.cagr, -3.2)
  near(s.sharpe, 0)
  const b = stats([100, 120, 108], 0, 2)
  near(b.sortino, 1)
  near(b.sharpe, 1 / 3)
  assert.equal(stats([5, 5, 5]).sharpe, null)
  assert.equal(stats([5, 6, 7]).sortino, null)
  assert.equal(stats([]).n, 0)
})
test('moving average, RSI and previous channel exclude the current breakout', () => {
  const cfg = { ...defaults, fast: 2, slow: 3 }
  assert.equal(signal([1, 2, 3, 4], cfg), 'buy')
  assert.equal(signal([1, 2, 3, 4], { ...cfg, kind: 'breakout' }), 'buy')
  assert.equal(signal([2, 3, 4, 3], { ...cfg, kind: 'breakout' }), 'wait')
  assert.equal(rsi([1, 1, 1]), 50)
  assert.equal(signal([4, 3, 2, 1], { ...cfg, kind: 'rsi' }), 'buy')
  assert.equal(signal([2, 3, 4, 5], { ...cfg, kind: 'rsi' }, 4), 'sell')
  assert.equal(signal([5, 4, 3], { ...cfg, kind: 'hold' }, 5), 'sell')
})
test('T-day signal executed at T+1 close and invariant to all later prices', () => {
  const cfg = { ...defaults, fast: 2, slow: 3, allocation: 100, fee: 0, capital: 1000 }
  const run = backtest(bars([1, 2, 3, 4, 50, 55, 70]), cfg)
  assert.equal(run.trades[0].date, 'D4')
  assert.equal(run.trades[0].qty, 20)
  assert.deepEqual(run.values, [1000, 1000, 1100, 1400])
  const next = backtest(bars([1, 2, 3, 4, 50, 55, 1, 2]), cfg)
  assert.deepEqual(next.values.slice(0, 3), run.values.slice(0, 3))
  assert.throws(() => backtest(bars([1, 2, 3, 4]), cfg))
})
test('fractional paper orders charge fees on entry and exit', () => {
  const cfg = { ...defaults, kind: 'hold', capital: 1010, fee: 100, allocation: 100 }
  const b = initBook(cfg.capital)
  step(b, cfg, [99], { price: 100, date: '1' })
  near(b.cash, 0)
  near(b.qty, 10)
  near(b.trades[0].fee, 10)
  step(b, cfg, [100, 90], { price: 80, date: '3' })
  near(b.cash, 792)
  near(b.qty, 0)
  near(b.trades[1].pnl, -218)
})
test('thresholds include equality, fall compares signed percentage points', () => {
  const q = { price: 100, change: -3 }
  for (const [op, n, hit] of [
    ['above', 100, true],
    ['below', 99, false],
    ['rise', 1, false],
    ['fall', -3, true],
  ])
    assert.equal(matchRule({ op, threshold: n }, q), hit)
})
test('canonical securities are valid after a round trip and funds stay distinct', () => {
  for (const [v, s] of [
    ['600519', 'sh600519'],
    ['000001', 'sz000001'],
    ['00700', 'hk00700'],
    ['AAPL', 'usAAPL'],
    ['F000001', 'f000001'],
    ['sh000001', 'sh000001'],
    ['usNVDA', 'usNVDA'],
    ['../../etc', ''],
  ]) {
    assert.equal(norm(v), s)
    assert.equal(norm(s), s)
  }
  assert.equal(currency('usMETA'), 'USD')
})
