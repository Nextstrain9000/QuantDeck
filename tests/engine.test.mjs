import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stats, rsi, matchRule } from '../shared/engine.mjs'
import { norm, currency } from '../shared/symbol.mjs'
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b)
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
test('simple RSI', () => {
  assert.equal(rsi([1, 1, 1]), 50)
  assert.equal(rsi([1, 2, 3]), 100)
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
