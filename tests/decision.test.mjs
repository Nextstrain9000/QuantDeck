import test from 'node:test'
import assert from 'node:assert/strict'
import {
  priceRequirements,
  valuationStudy,
  valuationBrief,
  observationCap,
} from '../shared/expectations.mjs'
import {
  fitStyle,
  returnPanel,
  styleExclusion,
  styleTrack,
  styleStudy,
  styleBrief,
} from '../shared/style-analysis.mjs'
import { evidencePoint, evidenceChanges, watchText } from '../shared/decision-watch.mjs'
import { parseValueHistory } from '../server/valuation.mjs'
import { hurdleLines, fundLines } from '../shared/decision-text.mjs'

const close = (a, b, eps = 1e-8) => assert.ok(Math.abs(a - b) < eps, a + ' != ' + b)
const date = (k) => new Date(Date.UTC(2019, k, 28)).toISOString().slice(0, 10)
const latest = date(72)
const history = Array.from({ length: 73 }, (_, k) => ({
  date: date(k),
  pe: k === 72 ? 10 : 10 + k / 10,
  pb: 1,
  close: 10,
  cap: 1e9,
  shares: 1e8,
}))
const dossier = () => ({
  symbol: 'sh600519',
  price: 10,
  quoteDate: latest,
  timing: { date: latest },
  reports: [{ period: '2024-09-30', notice: '2024-10-28', adjusted: 65e6 }],
  bridge: { ttm: { profit: 1e8, adjusted: 9e7, operating: 1.3e8, free: 5e7 } },
})

test('value history requires correct ticker and date and excludes future rows', () => {
  const row = {
    SECURITY_CODE: '600519',
    SECUCODE: '600519.SH',
    TRADE_DATE: latest,
    CLOSE_PRICE: '10',
    PE_TTM: '10',
    PB_MRQ: '1',
  }
  const data = (r) => parseValueHistory({ success: true, result: { data: r } }, 'sh600519', latest)
  assert.throws(() => data([{ ...row, SECUCODE: '600519.SZ' }]))
  assert.throws(() => data([row, row]))
  assert.deepEqual(
    data([row, { ...row, TRADE_DATE: date(73) }]).map((x) => x.date),
    [latest],
  )
})
test('only closed months enter an issuer multiple; do not backfill same-month quotes', () => {
  const d = dossier(),
    lens = valuationStudy(d, history)
  assert.equal(lens.sample, 60)
  assert.equal(lens.historical, true)
  assert.equal(lens.first, date(12))
  assert.equal(lens.last, date(71))
  close(lens.exits[1], 14.15)
  const earlier = { ...history.at(-1), date: latest.slice(0, 8) + '01', pe: 1000 }
  const compare = valuationStudy(d, [...history.slice(0, -1), earlier, history.at(-1)])
  assert.deepEqual(compare.exits, lens.exits)
  const { central, compression } = priceRequirements(lens, 5, 0.12)
  close(central.needed / 1e9, 1.12 ** 5 / 14.15)
  close(compression.growth, 1.12 / 0.7 ** 0.2 - 1)
  assert.throws(() => priceRequirements(lens, 2, 0.1))
  assert.throws(() => priceRequirements(lens, 1, -0.1))
  assert.match(valuationStudy(d, history, null, { check: { discrepancies: [{}] } }).error, /不一致/)
  assert.match(valuationStudy({ ...d, price: 12 }, history).error, /不一致/)
  assert.ok(valuationStudy(d, history.slice(0, -1)).error)
})
test('losses, inadequate coverage and bank multiples use separate assumptions', () => {
  const d = dossier()
  d.bridge.ttm.adjusted = -1e8
  const lost = valuationStudy(d, history)
  assert.equal(lost.turnaround, true)
  assert.deepEqual(lost.exits, [10, 15, 20])
  assert.equal(lost.defaults.compression, null)
  assert.equal(lost.defaults.central.growth, null)
  assert.match(hurdleLines(lost).join(), /不能用增速/)
  assert.equal(observationCap(lost, {}), null)
  const sparse = valuationStudy(dossier(), history.slice(-28))
  assert.ok(!sparse.historical && !sparse.turnaround)
  assert.equal(observationCap(sparse, {}), null)
  d.reports[0].bank = true
  const pb = valuationStudy(d, history)
  assert.equal(pb.metric, 'PB')
  assert.equal(pb.cash, null)
  assert.equal(pb.recurring, null)
  assert.equal(valuationBrief(pb).basis, '期末净资产')
  close(pb.defaults.central.growth, 0.08)
})
test('an observation ceiling is reproducible, floored to cents, and responds monotonically to assumptions', () => {
  const lens = valuationStudy(dossier(), history)
  const base = { hurdle: 0.12, years: 3, exit: 'low', growth: 0.03, buffer: 0.1 }
  const make = (patch) => observationCap(lens, { ...base, ...patch })
  const c = make({})
  const expected = ((0.9 * 1.03 ** 3 * lens.exits[0]) / 1.12 ** 3) * 0.9
  assert.ok(c.limit <= expected && expected - c.limit < 0.01)
  assert.ok(make({ growth: 0.01 }).limit < c.limit)
  assert.ok(make({ buffer: 0.05 }).limit > c.limit)
  assert.ok(make({ exit: 'median' }).limit > c.limit)
  assert.throws(() => make({ exit: 'max' }))
  assert.throws(() => make({ growth: 3 }))
})
const rows = Array.from({ length: 82 }, (_, k) => {
  const x = Array.from({ length: 6 }, (_, j) => 0.03 * Math.sin((k + 1) * (j + 1) * 0.29))
  return { x, y: 0.25 * x[1] + 0.75 * x[4] + 0.002, from: date(k), date: date(k + 1) }
})
test('style regression recovers long-only weights despite a nonzero intercept', () => {
  const weights = fitStyle(rows)
  close(weights[1], 0.25, 1e-6)
  close(weights[4], 0.75, 1e-6)
  close(
    weights.reduce((s, n) => s + n, 0),
    1,
  )
  assert.ok(weights.every((w) => w >= 0))
  assert.throws(() => fitStyle(rows.slice(0, 3)))
  const flat = fitStyle(rows.map((r) => ({ ...r, x: [0, 0], y: 0 })))
  close(flat[0] + flat[1], 1)
})
test('the one month gap and forward test are truly excluded from the chosen allocation', () => {
  const before = styleTrack(rows)
  assert.equal(before[0].trainThrough, rows[23].date)
  assert.equal(before[0].date, rows[25].date)
  const changed = rows.map((r, i) => (i >= 24 ? { ...r, x: [0, 1, 0, 0, 0.5, 0], y: 0.9 } : r))
  const after = styleTrack(changed)
  assert.deepEqual(before[0].weights, after[0].weights)
  assert.notEqual(before[0].benchmark, after[0].benchmark)
  close(before[0].residual, 0.002, 1e-7)
  assert.deepEqual(styleTrack(rows.slice(0, 46)), before.slice(0, 21))
})
function samples() {
  const nav = [{ date: date(0), price: 1 }],
    monthly = [{ date: date(0), levels: Array(6).fill(1) }]
  for (const r of rows) {
    nav.push({ date: r.date, price: nav.at(-1).price * (1 + r.y) })
    monthly.push({ date: r.date, levels: r.x.map((v, j) => monthly.at(-1).levels[j] * (1 + v)) })
  }
  return { nav, monthly }
}
test('manager claims require both training and evaluation months within a stable tenure', () => {
  const { nav, monthly } = samples()
  const d = {
    fund: { name: '研究成长', type: '混合型' },
    team: { current: { start: date(5) } },
    timing: { date: date(82) },
  }
  const known = styleStudy(d, nav, monthly)
  assert.ok(known.within)
  assert.match(styleBrief(known).scope, /现任/)
  assert.ok(known.team.n < known.all.n)
  assert.ok(known.team.fit > 0.99)
  assert.match(fundLines(known).join(), /团队任期/)
  d.team.current.start = date(68)
  const newer = styleStudy(d, nav, monthly)
  assert.ok(!newer.within && !newer.team)
  assert.match(styleBrief(newer).scope, /不能归因/)
  for (const type of ['货币型', '债券型', '股票型指数', '混合型QDII'])
    assert.ok(styleExclusion({ type, name: '研究' }))
  assert.ok(
    returnPanel(
      nav.filter((b) => b.date !== date(75)),
      monthly,
      date(82),
    ).length < 8,
  )
  assert.match(styleStudy(d, nav.slice(-14), monthly).error, /连续/)
})
test('notifications compare only prior observed, current dates, not absent fields or stale previews', () => {
  const d = dossier(),
    lens = valuationStudy(d, history)
  const prior = evidencePoint(d, {
    lens: { ...lens, percentile: 0.55 },
    strategy: { asOf: latest, member: true, rule: 'a', preview: { selected: false } },
  })
  const later = { ...d, timing: { date: date(73) } }
  const next = evidencePoint(later, {
    lens: { ...lens, percentile: 0.15, date: date(73), cash: -1 },
    strategy: { asOf: date(73), member: true, rule: 'a', preview: { selected: true, rank: 4 } },
  })
  const gap = evidenceChanges(prior, { date: date(73) })
  assert.deepEqual(gap.changes, [])
  const moved = evidenceChanges(gap.saved, next)
  assert.match(moved.changes.join(), /经营现金流/)
  assert.match(moved.changes.join(), /低四分位/)
  assert.match(moved.changes.join(), /进入策略预览/)
  assert.equal(evidenceChanges(moved.saved, next).changes.length, 0)
  assert.equal(evidenceChanges(moved.saved, prior).changes.length, 0)
  assert.ok(watchText(moved.saved).length >= 2)
  assert.ok(!evidencePoint(later, { strategy: { asOf: date(73), member: true, stale: true } }).lab)
})
