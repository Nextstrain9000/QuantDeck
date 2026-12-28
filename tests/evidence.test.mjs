import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  earningsBridge,
  levels,
  testMove,
  nextScenarios,
  valuationLens,
  firmCheckpoints,
} from '../shared/accounting.mjs'
import { priceConditions, signal } from '../shared/insight.mjs'
import { evaluateCase, modelReview } from '../shared/evidence.mjs'
import {
  regime,
  eventStudy,
  sampleEvents,
  distribution,
  relativeRisk,
  validSeries,
} from '../shared/events.mjs'
import { benchmarkFor } from '../server/longseries.mjs'
import { matchReport, reconcile } from '../server/filings.mjs'
import { parseArchive } from '../server/holdings.mjs'
import {
  parseHoldings,
  commonPositions,
  priorPositions,
  compactPositions,
} from '../shared/positions.mjs'

const day = 86400000
const date = (i) => new Date(Date.UTC(2022, 0, 1) + i * day).toISOString().slice(0, 10)
const series = (n, fn = (i) => 10 + i * 0.1) =>
  Array.from({ length: n }, (_, i) => ({ date: date(i), price: fn(i) }))
const report = (period, adjusted, profit = adjusted) => ({
  period,
  adjusted,
  profit,
  revenue: 200,
  operating: 21,
  free: 12,
})
const current = report('2026-09-30', -10, 14)
test('fiscal bridge uses arithmetic only from comparable cumulative reports', () => {
  const bridge = earningsBridge([
    current,
    report('2026-06-30', 4, 19),
    report('2025-12-31', 10),
    report('2025-09-30', -3),
  ])
  assert.equal(bridge.quarterly.adjusted, -14)
  assert.equal(bridge.quarterly.profit, -5)
  assert.equal(bridge.ttm.adjusted, 3)
  assert.equal(bridge.nonRecurring, 24)
  assert.equal(bridge.marginChange, -3.5)
  assert.equal(earningsBridge([current, report('2025-06-30', 0)]).quarterly.adjusted, null)
  assert.equal(earningsBridge([current, report('2025-09-30', 0)]).ttm.adjusted, null)
  assert.equal(earningsBridge([report('2026-03-31', 31)]).quarterly.adjusted, 31)
  assert.equal(earningsBridge([report('2026-12-31', 400)]).ttm.adjusted, 400)
  assert.equal(earningsBridge([]), null)
})
test('negative recurring earnings veto a technical entry, missing data never passes', () => {
  const bars = series(70, (i) => (i < 50 ? 90 : i === 68 ? 98 : i === 69 ? 102 : 100))
  const f = { ...current, growth: 50, roe: 12 }
  const run = (fin) => signal(bars, { fin, requiresReport: true }, Date.parse(date(70)))
  assert.equal(run({ ...f, adjusted: 1 }).state, 'entry')
  assert.equal(run(f).state, 'risk')
  assert.equal(run({ ...f, adjusted: null }).state, 'wait')
  assert.equal(run({ ...f, adjusted: 1, stale: true }).financeOK, false)
  assert.ok(!run(f).checks[1].ok)
  const d = {
    timing: run(f),
    reports: [f],
    bridge: earningsBridge([f]),
    pe: 4,
    peer: { count: 10, metric: 'PE', median: 12 },
  }
  assert.match(valuationLens(d).note, /扣非/)
  assert.match(firmCheckpoints(d)[0], /扣非/)
  assert.match(evaluateCase(d).headline, /扣非/)
  const mismatch = evaluateCase(d, null, { check: { discrepancies: [{ field: 'adjusted' }] } })
  assert.match(mismatch.headline, /差异/)
  assert.ok(!mismatch.supporting.some((s) => s.includes('归母')))
})
test('valuation hurdle requires recent comparable denominators and valid earnings', () => {
  const d = {
    timing: { date: date(124) },
    peerDate: date(120),
    pe: 15,
    pb: 1.5,
    reports: [{ adjusted: 30 }],
    peer: { median: 12, count: 4, metric: 'PE' },
  }
  assert.equal(valuationLens(d).hurdle, 25)
  assert.equal(valuationLens({ ...d, peerDate: date(50) }).hurdle, undefined)
  assert.equal(valuationLens({ ...d, bridge: { ttm: { adjusted: -1 } } }).hurdle, undefined)
  const bank = valuationLens({
    ...d,
    reports: [{ bank: true }],
    peer: { count: 6, metric: 'PB', median: 2 },
  })
  assert.equal(bank.hurdle, -25)
  assert.equal(bank.basis, '每股净资产')
})
test('hypothetical next close reproduces the recomputed 20/60-day price rules', () => {
  const coverage = new Set()
  for (let j = 0; j < 60; j++) {
    const bars = series(70, (i) => Number((100 + 5 * Math.sin(0.2 * i + j) + i * 0.09).toFixed(4)))
    const point = levels(bars, { ma20: 100 })
    for (const move of [-14, -4.2, -0.15, 1, 3.7, 6.1, 10, 15]) {
      const simulated = testMove(point, move)
      const actual = priceConditions([
        ...bars,
        { price: bars.at(-1).price * (1 + move / 100), date: date(70) },
      ])
      for (const key of ['trend', 'entry', 'add', 'risk']) {
        if (actual[key]) coverage.add(key)
        assert.equal(simulated[key], actual[key], key + ' for ' + j + '/' + move)
      }
      assert.ok(Math.abs(simulated.line - actual.ma20) < 0.00011)
    }
  }
  assert.equal(coverage.size, 4)
  assert.equal(testMove(null, 1), null)
})
test('invalid timestamps, duplicate days, nonpositive prices and unfinished series are excluded', () => {
  const bars = series(160)
  for (const bad of [
    [...bars, bars.at(-1)],
    [{ price: 1, date: '2023-02-29' }],
    [{ date: date(0), price: 0 }],
    [],
  ])
    assert.equal(validSeries(bad), false)
  assert.equal(eventStudy(bars, [], date(160)), null)
  assert.equal(eventStudy(bars.slice(0, 70)), null)
  assert.equal(distribution([]).positive, null)
  assert.equal(distribution([{ roi: 0, dd: 0, benchmark: null }]).median, 0)
})
test('a match at t uses no future prices and counts the next close as t+1, not entry-day return', () => {
  const bars = series(120, (i) => (i === 64 ? 10 : i === 65 ? 100 : 110))
  const labels = bars.map(() => ({ key: 'same' }))
  const indices = new Map([
    [date(65), 100],
    [date(69), 140],
    [date(70), 120],
  ])
  const a = sampleEvents(bars, indices, 5, labels, 'same', 64, 120).events
  assert.deepEqual([a[0].date, a[0].start, a[0].end], [date(64), date(65), date(70)])
  assert.equal(a[0].roi, 10)
  assert.equal(a[0].benchmark, 20)
  assert.ok(a.slice(1).every((e, i) => e.start > a[i].end))
  indices.delete(date(70))
  assert.equal(sampleEvents(bars, indices, 5, labels, 'same', 64, 120).events[0].benchmark, null)
  const changed = bars.map((b, i) => (i > 64 ? { ...b, price: 1 } : b))
  assert.deepEqual(regime(changed, 64), regime(bars, 64))
})
test('no future bars influence a snapshot and no performance window crosses the split', () => {
  const bars = series(980, (i) => 30 + Math.sin(i / 7) * 2 + i / 500)
  const a = eventStudy(bars, [], date(779))
  const b = eventStudy(bars.slice(0, 780))
  assert.deepEqual(a, b)
  for (const group of [a.windows, a.entry, a.add])
    for (const w of group) {
      assert.equal(w.all.n, w.early.n + w.later.n)
      assert.ok(w.events.every((e) => e.end < a.split || e.date >= a.split))
      assert.ok(w.events.every((e) => e.end <= a.last))
      assert.ok(w.events.slice(1).every((e, i) => e.start > w.events[i].end))
    }
  const compact = modelReview({
    review: a,
    outline: evaluateCase({ timing: { label: '等待', reasons: [], checks: [] }, reports: [] }),
  })
  assert.equal(compact.analog.window.length, 1)
  assert.equal(compact.analog.window[0].days, 20)
  assert.equal(compact.technicalOnly.length, 2)
  assert.equal(JSON.stringify(compact).includes('openClose'), false)
})
test('benchmark risk requires matching dates, does not invent zero tracking error ratios', () => {
  const bars = series(380, (i) => 100 + Math.sin(i * 0.08))
  const a = relativeRisk(bars, bars)
  assert.equal(a.n, 252)
  assert.equal(a.beta, 1)
  assert.equal(a.ir, null)
  assert.equal(a.excess, 0)
  assert.equal(a.trackingError, 0)
  assert.equal(relativeRisk(bars, bars.slice(0, 100)), null)
  assert.equal(benchmarkFor('f000001', { type: '债券型', name: '样本' }), null)
  assert.equal(benchmarkFor('f005555', { type: '指数型', name: '纳斯达克指数' }), null)
  assert.equal(benchmarkFor('usSPY'), null)
})
test('CNINFO linkage rejects mismatched tickers, future publications, summaries, and foreign links', () => {
  const a = {
    announcementTitle: '测试公司2026年第三季度报告',
    secCode: '000525',
    adjunctUrl: 'finalpage/2026-10-24/12345.PDF',
  }
  const select = (v, cutoff = '2026-12-25') => matchReport([v], '000525', current.period, cutoff)
  assert.equal(select(a).date, '2026-10-24')
  assert.equal(select(a, '2026-10-23'), null)
  for (const mod of [
    { secCode: '600000' },
    { announcementTitle: '2026年第三季度报告摘要' },
    { announcementTitle: '2025年第三季度报告' },
    { adjunctUrl: 'https://bad.example/a.pdf' },
  ])
    assert.equal(select({ ...a, ...mod }), null)
})
test('PDF numeric checks preserve signs, units, cumulative quarter column and source discrepancies', () => {
  const page =
    '证券代码：000525|单位：元|归属于上市公司股东的净利润|3.00|10.0%|14.00|20.0%|归属于上市公司股东的扣除非经常性损益的净利润|-5.00|-33.0%|−10.00|-80.0%'
  const table = '非经常性损益项目|单位：元|债务重组损益|3.00|16.00|行|合计|24.00'
  const check = reconcile([page, table], '000525', current)
  assert.equal(check.debtRestructuring, 16)
  assert.equal(check.totalPage, 2)
  assert.equal(reconcile([page], '600001', current), null)
  assert.equal(reconcile([page.replace('单位：元', '')], '000525', current), null)
  assert.equal(
    reconcile([page.replace('单位：元', '单位：万元')], '000525', current).discrepancies[0].filing,
    140000,
  )
  assert.deepEqual(reconcile([page], '000525', { ...current, adjusted: 10 }).discrepancies, [
    { field: 'adjusted', filing: -10, feed: 10 },
  ])
})
test('disclosed stock overlap is limited to identical instruments, not names or different report dates', () => {
  const raw = {
    Success: true,
    Expansion: '2026-09-30',
    Datas: {
      fundStocks: Array.from({ length: 10 }, (_, j) => ({
        GPDM: String(600000 + j),
        GPJC: '股票' + j,
        NEWTEXCH: '1',
        JZBL: 9 - j * 0.5,
        INDEXNAME: '样本',
      })),
    },
  }
  const a = parseHoldings(raw, 'f110022', '2026-12-25')
  assert.equal(a.cover, 67.5)
  assert.equal(a.top3, 25.5)
  assert.equal(a.sectors[0].weight, 67.5)
  const b = {
    ...a,
    symbol: 'f005827',
    stocks: [
      { ...a.stocks[0], weight: 4 },
      { ...a.stocks[1], id: '116.600001' },
    ],
  }
  assert.equal(commonPositions(a, b).overlap, 4)
  assert.equal(commonPositions(a, { ...b, date: '2026-06-30' }), null)
  assert.equal(parseHoldings(raw, 'f110022', '2026-08-31'), null)
  assert.equal(
    parseHoldings(
      { ...raw, Datas: { fundStocks: [raw.Datas.fundStocks[0], raw.Datas.fundStocks[0]] } },
      'f110022',
      '2026-12-25',
    ),
    null,
  )
  const prior = {
    ...a,
    date: '2026-06-30',
    stocks: a.stocks.map((r) => ({ ...r, weight: r.weight - 0.1 })),
  }
  assert.equal(priorPositions(a, prior).diff, 1)
  assert.equal(priorPositions(a, { ...prior, date: '2025-12-31' }), null)
  assert.equal(compactPositions(a).topNames.length, 3)
  assert.deepEqual(parseArchive('<h4>missing issuer</h4><tbody></tbody>', '110022'), [])
})
test('next quarter break-even uses three quarters, handles annual rollover and incomplete prior periods', () => {
  const q1 = report('2026-03-31', 10),
    q2 = report('2026-06-30', -20),
    q3 = report('2026-09-30', -50),
    q4 = report('2026-12-31', -10)
  const prior = [
    report('2025-12-31', 75),
    report('2025-09-30', 60),
    report('2025-06-30', 30),
    report('2025-03-31', 20),
  ]
  const next = (xs) => earningsBridge(xs).nextReport
  assert.equal(next([q1, ...prior]).adjustedQuarterForPositiveTTM, -55)
  assert.equal(next([q2, q1, ...prior]).adjustedQuarterForPositiveTTM, 5)
  assert.equal(next([q3, q2, q1, ...prior]).adjustedQuarterForPositiveTTM, 50)
  assert.equal(next([q3, q2, q1, ...prior]).priorYearQuarter, 15)
  assert.equal(next([q4, q3, q2, q1]).adjustedQuarterForPositiveTTM, 20)
  assert.equal(next([q4, q3, q2, q1]).period, '2027-03-31')
  assert.equal(next([q4, q3]).adjustedQuarterForPositiveTTM, null)
})

test('next-day scenario ranges agree with every slider point and are blocked for financial or filing conflicts', () => {
  const seen = new Set()
  for (let i = 1; i <= 32; i++) {
    const x = levels(
      series(70, (j) => 110 + Math.sin(i + j * 0.2) * 6 + j * 0.15),
      { ma20: 102 },
    )
    const ranges = nextScenarios(x, true)
    for (const key of ['entry', 'add']) {
      if (ranges[key].length) seen.add(key)
      for (let k = -150; k <= 150; k++) {
        const match = ranges[key].some(([low, high]) => k / 10 >= low && k / 10 <= high)
        assert.equal(match, testMove(x, k / 10, true)[key])
      }
    }
    assert.equal(nextScenarios(x, false).blocked, true)
    assert.equal(nextScenarios(x, true, true).entry, undefined)
  }
  assert.equal(seen.size, 2)
})
