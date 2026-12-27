import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rank, summarize, percentile, windowBars, weights, modes } from '../shared/rank.mjs'
import { parseRank } from '../server/discovery.mjs'
import { yahooCode, parseYahoo } from '../server/markets.mjs'
test('weighted percentiles give tied candidates equal scores', () => {
  assert.equal(percentile([2, 2, 3, 4], 2), (100 * 0.5) / 3)
  assert.equal(percentile([1, 2, 3], 3), 100)
  assert.equal(percentile([1, 2, 3], NaN), 0)
  for (const mode of modes)
    for (const stock of [true, false]) {
      const w = weights(mode, stock)
      assert.equal(
        w.reduce((a, b) => a + b, 0),
        100,
      )
      if (!stock) assert.equal(w[5], 0)
    }
})
test('valuation never rewards negative or missing PE; funds do not use PE', () => {
  const data = [12, -4, 18, null].map((pe, i) => ({
    symbol: 's' + i,
    pe,
    trend: 5,
    periods: { 12: { sharpe: 1.2, roi: 5, vol: 10, dd: -10 } },
  }))
  const stocks = rank(data, 12, '价值', true)
  assert.equal(stocks[0].pe, 12)
  assert.equal(stocks[0].grades[5], 100)
  for (const x of stocks.filter((x) => !(x.pe > 0))) assert.equal(x.grades[5], 0)
  assert.equal(new Set(rank(data, 12, '综合', false).map((x) => x.score)).size, 1)
})
test('greater losses reduce the defensive score, unavailable samples are excluded', () => {
  const period = { sharpe: 1.2, roi: 5, vol: 10, dd: -10 }
  const rows = [period, { ...period, dd: -16 }, { ...period, sharpe: null }, { ...period, vol: 0 }].map(
    (p, i) => ({ symbol: 's' + i, trend: 2, periods: { 12: p } }),
  )
  const result = rank(rows, 12, '稳健', false)
  assert.equal(result.length, 2)
  assert.equal(result[0].symbol, 's0')
  assert.equal(rank(rows, 3, '稳健', false).length, 0)
})
test('calendar boundaries account for month end, gaps and incomplete history', () => {
  const list = Array.from({ length: 395 }, (_, i) => ({
    price: 100 + i * 0.1,
    date: new Date(Date.UTC(2023, 1, 1 + i)).toISOString().slice(0, 10),
  }))
  assert.equal(list.at(-1).date, '2024-03-01')
  assert.equal(windowBars(list.slice(0, -1), 12)[0].date, '2023-02-28')
  assert.equal(windowBars(list.slice(-66), 12).length, 0)
  assert.equal(summarize(list).points.length, 65)
  assert.equal(summarize([...list, list.at(-1)]), null)
  assert.equal(summarize(list.slice(-3)), null)
})
test('only parse arrays of fund data, never execute page scripts', () => {
  const text =
    'var rankData = {datas:["110022,基金A,x,d,1,1,0,1,2,3,4,5","111111,基金B,x,d,1,1,0,1,2,3,4,--"],allRecords:2}'
  assert.equal(parseRank(text).length, 1)
  assert.throws(() => parseRank('var rankData = {datas: [test()],x:3}'))
})
test('alternative chart source maps shares and adjusts all OHLC by the same factor', () => {
  assert.equal(yahooCode('hk00700'), '0700.HK')
  assert.equal(yahooCode('sh600519'), '600519.SS')
  assert.equal(yahooCode('sz300750'), '300750.SZ')
  const bars = parseYahoo({
    meta: { exchangeTimezoneName: 'Asia/Shanghai' },
    timestamp: [0, 86400],
    indicators: {
      quote: [{ close: [5, 3], low: [3, 2], high: [6, 4], open: [4, 3], volume: [90, 88] }],
      adjclose: [{ adjclose: [2.5, 3] }],
    },
  })
  assert.equal(bars[0].open, 2)
  assert.equal(bars[0].price, 2.5)
  assert.equal(bars[0].volume, 90)
})

import { scanTop, ruleName, passes } from '../shared/rank.mjs'
test('rank subscriptions only notify new members on a newer complete scan', () => {
  const rule = { scope: 'cn', mode: '综合', months: 12, filters: { pe: 20 }, members: [], scanned: 0 }
  const rows = Array.from({ length: 7 }, (_, i) => ({
    name: String(i),
    symbol: 's' + i,
    pe: 15 - i,
    trend: i,
    periods: { 12: { sharpe: 1 + i, roi: 10 + i, vol: 10, dd: -8 } },
  }))
  const batch = { total: 7, updated: 1, rows }
  const first = scanTop(rule, batch)
  assert.equal(first.members.length, 5)
  assert.deepEqual(first.entrants, [])
  Object.assign(rule, first)
  assert.equal(scanTop(rule, batch), undefined)
  rows[6].pe = -1
  assert.equal(scanTop(rule, { ...batch, updated: 2, busy: true }), undefined)
  assert.equal(scanTop(rule, { ...batch, updated: 2, error: 'offline' }), undefined)
  assert.equal(scanTop(rule, { ...batch, updated: 2, total: 11 }), undefined)
  const second = scanTop(rule, { ...batch, updated: 2 })
  assert.deepEqual(
    second.entrants.map((r) => r.symbol),
    ['s1'],
  )
  Object.assign(rule, second)
  assert.deepEqual(scanTop(rule, { ...batch, updated: 3 }).entrants, [])
  assert.match(ruleName(rule), /沪深 300.*市盈率 ≤ 20/)
})
test('threshold rules respect zero constraints and loss magnitudes', () => {
  const r = { pe: 10, dd: -6, roi: -2, sharpe: 0 }
  assert.equal(passes(r, { dd: 6, sharpe: 0, roi: -2 }), true)
  assert.equal(passes(r, { dd: 5 }), false)
  assert.equal(passes(r, { roi: 0 }), false)
  assert.equal(passes({ ...r, pe: -1 }, { pe: 20 }), false)
})

import { parseConstituents } from '../server/constituents.mjs'
import { utils, write } from '@e965/xlsx'
test('CSI index workbook must contain 300 distinct constituents with the same fresh date', () => {
  const header = ['date', 'code', '', '', 'Constituent Code', '', '', 'exchange']
  const rows = Array.from({ length: 300 }, (_, i) => [
    '20261225',
    '000300',
    '',
    '',
    String(i + 1).padStart(6, '0'),
    '',
    '',
    '深圳证券交易所',
  ])
  const excel = (entries) => {
    const book = utils.book_new()
    utils.book_append_sheet(book, utils.aoa_to_sheet([header, ...entries]), 'Index')
    return write(book, { bookType: 'xls', type: 'buffer' })
  }
  const now = Date.parse('2026-12-27')
  const file = excel(rows)
  const parsed = parseConstituents(file, now)
  assert.equal(parsed.symbols[0], 'sz000001')
  assert.equal(parsed.date, '2026-12-25')
  assert.throws(() => parseConstituents(file, Date.parse('2027-02-01')), /有效期/)
  assert.throws(() => parseConstituents(excel(rows.slice(1)), now), /结构/)
  assert.throws(() => parseConstituents(excel([...rows.slice(1), rows[1]]), now), /重复/)
})
