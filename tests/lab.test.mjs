import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  rosterAt,
  allMembers,
  rosterTimeline,
  mainland,
  researchLedger,
} from '../server/lab/universe.mjs'
import { verifiedHistory, marketCut } from '../server/lab/panel.mjs'
import { loadPacket, securityView } from '../server/lab/views.mjs'
import {
  joinTail,
  parseActions,
  adjustedSeries,
  parseValuations,
  calendarPlan,
  parseCloses,
} from '../server/lab/market.mjs'
import { createArchive } from '../server/lab/archive.mjs'
import { series, priceFactors, valueFactors, top } from '../shared/lab/cross-section.mjs'
import { blockInterval, midranks, spearman, drawdown } from '../shared/lab/stats.mjs'
import { emptyBook, simulatePeriod, simulate, reason } from '../shared/lab/portfolio.mjs'
import { decision } from '../shared/lab/replay.mjs'
import { labBrief, describeLab } from '../shared/lab/brief.mjs'
import { adviceGuard } from '../shared/lab/dossier.mjs'
import { windowFor } from '../shared/lab/timing.mjs'
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' != ' + b)
const symbol = 'sh600519'
test('CSI change dates control admission, never announcement dates, and every roster is complete', () => {
  const history = rosterTimeline()
  assert.equal(history.length, researchLedger.events.length + 1)
  for (const move of researchLedger.events) {
    const before = rosterAt(
      new Date(Date.parse(move.date) - 86400000).toISOString().slice(0, 10),
      history,
    )
    const after = rosterAt(move.date, history)
    assert.equal(new Set(after).size, 300)
    assert.ok(move.add.every((c) => !before.includes(c) && after.includes(c)))
    assert.ok(move.remove.every((c) => before.includes(c) && !after.includes(c)))
  }
  assert.ok(allMembers(history).length > 580)
  const last = history.at(-1),
    symbols = last.codes.map(mainland)
  assert.equal(verifiedHistory({ date: last.date, symbols }).length, history.length)
  assert.throws(() => verifiedHistory({ date: last.date, symbols: symbols.slice(1) }))
  const defect = structuredClone(researchLedger)
  defect.events[1].notice = defect.events[1].date
  assert.throws(() => rosterTimeline(defect))
  assert.throws(() => rosterAt('1990-01-01', history))
})
test('the current close never enters before the data cutoff, and the partial month stays a preview', () => {
  assert.equal(marketCut(Date.parse('2026-12-28T15:14:55+08:00')), '2026-12-25')
  assert.equal(marketCut(Date.parse('2026-12-28T15:15:01+08:00')), '2026-12-28')
  const a = calendarPlan([
    ...Array.from({ length: 252 }, (_, k) =>
      new Date(Date.UTC(2023, 0, k + 1)).toISOString().slice(0, 10),
    ),
    '2023-12-28',
    '2023-12-29',
    '2024-01-02',
    '2024-01-03',
  ])
  assert.equal(a[0].cut, '2023-12-28')
  assert.equal(a[0].entry, '2024-01-02')
  assert.equal(a[1].preview, true)
  assert.equal(a[1].entry, null)
})
test('frozen inputs verify their contents, survive re-fetches and cannot silently reconnect', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qd-lab-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const one = createArchive(dir)
  await one.use('p', '2023-12-29', async () => ({ close: 90 }))
  const hash = one.used.p.hash
  const next = createArchive(dir)
  assert.deepEqual(await next.use('p', '2023-12-29', () => assert.fail('network')), { close: 90 })
  next.publish('p', '2024-01-02', { close: 93 })
  const held = createArchive(dir, one.used)
  assert.deepEqual(await held.use('p', '2023-12-29', () => assert.fail()), { close: 90 })
  await assert.rejects(
    held.use('q', '2023-12-29', () => assert.fail()),
    /缺少归档/,
  )
  writeFileSync(join(dir, 'objects', hash + '.json.gz'), gzipSync('{"close":89}'))
  assert.throws(() => held.read(hash), /校验失败/)
})
test('corporate action parser rejects substituted symbols, duplicate dates and trailing code', () => {
  const text = 'var sh600519qfq={"total":1,"data":[{"d":"1900-01-01","f":"1"}]};'
  assert.deepEqual(parseActions(text, symbol), [['1900-01-01', 1, null]])
  assert.throws(() => parseActions(text, 'sh600000'))
  assert.throws(() => parseActions(text + 'alert(1)', symbol))
  assert.throws(() => parseActions(text.replace('1900-01-01', '2020-01-01'), symbol))
  assert.throws(() =>
    parseActions(
      'var sh600519qfq={"total":2,"data":[{"d":"1900-01-01","f":"1"},{"d":"1900-01-01","f":"1"}]}',
      symbol,
    ),
  )
})
test('stock split, ETF distribution and future adjustments obey the cutoff', () => {
  const rows = [
    ['2025-01-02', 100, 1],
    ['2025-01-03', 50, 1],
    ['2025-01-06', 55, 1],
  ]
  const inputs = {
    rows,
    actions: [
      ['1900-01-01', 2, null],
      ['2025-01-03', 1, null],
    ],
  }
  const path = adjustedSeries(inputs, '2025-01-06')
  near(path[1][1], 1)
  near(path[2][1], 1.1)
  const future = {
    rows,
    actions: [
      ['1900-01-01', 10, null],
      ['2025-01-03', 5, null],
      ['2025-02-01', 1, null],
    ],
  }
  assert.deepEqual(adjustedSeries(future, '2025-01-03'), path.slice(0, 2))
  near(
    adjustedSeries(
      {
        rows: [rows[0], ['2025-01-03', 98, 1]],
        actions: [
          ['1900-01-01', 1, 2],
          ['2025-01-03', 1, 0],
        ],
      },
      '2025-01-03',
    )[1][1],
    1,
  )
})
test('valuation, symbol, date and close mismatches cannot produce factors', () => {
  const date = '2025-01-02',
    row = {
      SECURITY_CODE: '600519',
      SECUCODE: '600519.SH',
      TRADE_DATE: date,
      CLOSE_PRICE: 100,
      PE_TTM: 10,
      PB_MRQ: 2,
      PCF_OCF_TTM: 5,
    }
  const data = { success: true, result: { pages: 1, data: [row] } }
  const parsed = parseValuations(data, date, ['600519'])[symbol]
  assert.throws(() => parseValuations(data, '2025-01-01', ['600519']))
  assert.throws(() => parseValuations(data, date, ['600518']))
  assert.throws(() =>
    parseCloses({ data: { code: '600519', market: 0, klines: [] } }, symbol, date, date),
  )
  const tape = series([date], [[date, 100, 100, 1]])
  const a = valueFactors(parsed, tape, 0, '工业')
  near(a.profitability, 0.2)
  near(a.conversion, 2)
  assert.match(valueFactors({ ...parsed, close: 99 }, tape, 0, '工业').veto, /收盘/)
  assert.match(valueFactors({ ...parsed, pcf: -5 }, tape, 0, '工业').veto, /现金流/)
  assert.equal(valueFactors({ ...parsed, pcf: -5 }, tape, 0, '金融地产').conversion, null)
  assert.ok(valueFactors({ ...parsed, pe: -5 }, tape, 0, '金融地产').veto)
})

const dates = Array.from({ length: 390 }, (_, i) =>
  new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
)
const tape = (prices) =>
  series(
    dates,
    prices.flatMap((p, i) => (p == null ? [] : [[dates[i], p, p, 1]])),
  )
test('incremental updates check overlapping identifiers, prices and valid observations', () => {
  const rows = dates.slice(0, 120).map((d, i) => [d, 100 + i, 100, null])
  assert.deepEqual(joinTail(rows.slice(0, 100), rows.slice(50), dates[119]), rows)
  const altered = structuredClone(rows)
  altered[90][1]++
  assert.equal(joinTail(rows.slice(0, 100), altered.slice(50), dates[119]), null)
  assert.equal(joinTail(rows.slice(0, 100), rows.slice(99), dates[119]), null)
  assert.equal(joinTail(rows.slice(0, 100), rows.slice(50), dates[121]), null)
})
test('tied ranks, group constraints, percentile uncertainty and chronological drawdown are reproducible', () => {
  assert.deepEqual(midranks([1, 3, 2, 2]), [0, 1, 0.5, 0.5])
  assert.equal(spearman([4, 3, 1, 1], [1, 2, 4, 4]), -1)
  const rows = Array.from({ length: 50 }, (_, i) => ({
    symbol: String(i),
    score: 50 - i,
    group: Math.floor(i / 10),
  }))
  const picks = top(rows)
  assert.equal(picks.length, 20)
  for (const same of Map.groupBy(picks, (r) => r.group).values()) assert.equal(same.length, 4)
  assert.deepEqual(blockInterval([1, 2, 3]), null)
  assert.deepEqual(
    blockInterval(Array(18).fill(0.2)).map((v) => +v.toFixed(2)),
    [0.2, 0.2],
  )
  const dd = drawdown([1.2, 0.8, 0.9, 1.4])
  assert.equal(dd.from, 0)
  assert.equal(dd.to, 1)
  near(dd.worst, -1 / 3)
})
test('past factors and the waiting signal ignore all quotes after their respective cutoffs', () => {
  const raw = dates.map((d, i) => 100 + Math.sin(i / 5) + i * 0.05)
  const before = tape(raw),
    future = tape(raw.map((v, i) => (i > 310 ? v * 3 : v)))
  assert.deepEqual(priceFactors(before, {}, 300), priceFactors(future, {}, 300))
  assert.deepEqual(
    windowFor({ dates, stocks: { [symbol]: before } }, symbol, 300, 320),
    windowFor({ dates, stocks: { [symbol]: future } }, symbol, 300, 320),
  )
  assert.ok(priceFactors(before, {}, 100).block)
  assert.equal(windowFor({ dates, stocks: { [symbol]: before } }, symbol, 20, 45), null)
})
test('drifted weights, delayed prices, asset suspensions and locked sells are marked, not erased', () => {
  const panel = { dates, stocks: { [symbol]: tape([100, 105, 110, 99, null, 98, 99]) } }
  const book = emptyBook()
  const first = simulatePeriod(book, panel, { [symbol]: 1 }, 0, 2)
  near(first.gain, 1.1 / 1.0015 - 1)
  const end = simulatePeriod(book, panel, {}, 3, 6)
  assert.equal(end.blocked.length, 1)
  assert.equal(end.retried, 1)
  assert.equal(end.stale, 1)
  near(end.gain, (98 / 99) * 0.9975 - 1)
  assert.deepEqual(book.hold, {})
  const slots = [0, 4].map((i) => ({ i, targets: { primary: { [symbol]: 1 } }, signalDate: dates[i] }))
  const delayed = simulate(panel, slots, { delay: 2, costFactor: 0 })
  near(delayed[0].gain, 99 / 110 - 1)
  const locked = tape([100, 110, 111])
  assert.match(reason(locked, symbol, 1, 'buy', dates[1]), /涨停/)
  assert.equal(reason(locked, 'sz300750', 1, 'buy', '2021-01-01'), null)
  const order = simulatePeriod(
    emptyBook(),
    { dates, stocks: { [symbol]: locked } },
    { [symbol]: 1 },
    1,
    2,
  )
  assert.equal(order.bought, 0)
  assert.equal(order.gain, 0)
  assert.throws(() => simulatePeriod(emptyBook(), panel, { [symbol]: 1.2 }, 1, 2))
})
test('involuntary merger uses the announced share ratio and the first tradable listing day', () => {
  const panel = {
    dates,
    stocks: { a: tape([100, 100, null, null]), b: tape([200, 201, 210, 211]) },
    actions: { [dates[2]]: [{ from: 'a', to: 'b', ratio: 0.5 }] },
  }
  const book = emptyBook()
  const result = simulatePeriod(book, panel, { a: 1 }, 1, 3, 0)
  near(result.gain, 0.05)
  assert.equal(result.converted[0].date, dates[2])
  assert.equal(result.retried, 1)
  assert.deepEqual(book.hold, {})
})
test('cost or interval failures suppress a strategy even after a high score', () => {
  const stats = {
    primary: { count: 30, total: 0.5, win: 0.55 },
    equal: { total: 0.3 },
    tracker: { total: 0.2 },
    doubled: { total: 0.28 },
  }
  const checks = { bad: 0, ci: [0.002, 0.01] }
  assert.equal(decision(stats, checks).state, 'failed')
  stats.doubled.total = 0.4
  assert.equal(decision(stats, checks).state, 'qualified')
  assert.equal(decision(stats, { ...checks, bad: 1 }).state, 'insufficient')
  const failed = decision(stats, { ...checks, ci: [-0.01, 0.01] })
  assert.match(adviceGuard(failed, { selected: true }, true), /没有通过/)
  assert.match(adviceGuard(failed, { selected: true }, true, true), /滞后/)
})
test('published evidence remains coherent and the unselected ticker gets no borrowed recommendation', () => {
  const { summary, cases } = loadPacket('reference')
  const s = summary.waiting
  assert.equal(summary.periods.length, s.periods.length)
  assert.equal(cases[summary.asOf].preview, true)
  assert.ok(!cases[summary.asOf].stop)
  for (const period of s.periods) {
    assert.equal(period.n + period.skipped, 300)
    for (const key of ['entry', 'add']) {
      const out = period[key]
      // Each of the four published fields is rounded to seven decimals.
      assert.ok(
        Math.abs(Object.values(out.attribution).reduce((a, b) => a + b, 0) - out.difference) < 2.01e-7,
      )
      assert.ok(out.missed + out.avoided <= period.n - out.triggered)
    }
  }
  const brief = labBrief(summary, cases[summary.periods[0].signalDate])
  assert.ok(brief.period.stop)
  assert.ok(describeLab({ ...brief, focus: 'waiting' }).includes('未等到按零'))
  assert.equal(securityView('f110022', 'reference').included, false)
})

test('same-close controls exclude the focal name and blocked purchases, and use only the fixed cohort', async () => {
  const { matchedPanel } = await import('../shared/lab/matched.mjs')
  const rows = Array.from({ length: 12 }, (_, i) => ({
    symbol: i,
    group: i < 9 ? 'A' : 'B',
    now: { gain: 0.01 },
    entry: { gain: i === 0 ? 0.1 : 0, idle: i !== 0, delay: 3 },
  }))
  const compare = () =>
    matchedPanel(rows, (i, d) => {
      assert.equal(d, 3)
      return { gain: i === 0 ? 0.1 : i < 9 ? 0.03 : i === 11 ? 12 : 0.06, blocked: i === 11 }
    })('entry')
  const result = compare()
  assert.equal(result.filled, 1)
  assert.equal(result.fallback, 0)
  near(result.effects.cash, (-0.01 * 11) / 12)
  near(result.effects.date, (0.036 - 0.01) / 12)
  near(result.effects.style, (0.03 - 0.036) / 12)
  near(result.effects.selection, (0.1 - 0.03) / 12)
  near(result.perFill, 0.07)
  rows[1].group = undefined
  assert.equal(compare().fallback, 1)
  near(compare().effects.style, 0)
  rows[0].entry = { gain: 0, idle: false, blocked: true }
  assert.equal(compare().perFill, null)
  near(compare().effects.cash, -0.01)
})
test('published same-close effects reconcile with both timing rules, including all skipped periods', () => {
  const { summary } = loadPacket('reference')
  for (const mode of ['entry', 'add']) {
    const w = summary.waiting
    const samples = [
      ...w.periods.map((m) => m[mode]),
      ...['all', 'early', 'check'].map((k) => w[mode][k]),
    ]
    for (const row of samples) {
      const r = row.matched
      assert.equal(r.filled, (row.triggered ?? row.reached) - row.blocked)
      assert.ok(r.fallback >= 0 && r.fallback <= r.filled)
      assert.ok(Math.abs(Object.values(r.effects).reduce((a, b) => a + b, 0) - row.difference) < 2.51e-7)
    }
  }
  const brief = labBrief(summary)
  assert.match(describeLab({ ...brief, focus: 'waiting' }), /同日对照/)
})
