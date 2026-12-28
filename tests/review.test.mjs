import { test } from 'node:test'
import assert from 'node:assert/strict'
import { marketDay, createReview, advanceReview, conditionDiff } from '../shared/review.mjs'
import {
  midRanks,
  spearman,
  rankOutcome,
  sensitivity,
  seriesGrid,
  crossSection,
  factorHistory,
  drivers,
  stylesFor,
} from '../shared/factors.mjs'
import { updatedRecord } from '../server/scorecard.mjs'

const start = Date.parse('2026-01-01T00:00:00Z')
const day = 86400000
const date = (i) => new Date(start + i * day).toISOString().slice(0, 10)
const bars = (len, fn = (i) => 100 + i) =>
  Array.from({ length: len }, (_, i) => ({ date: date(i), price: fn(i), source: 'fixture' }))
const symbol = 'sz000525'
const timing = {
  state: 'risk',
  label: '风险复核',
  date: date(2),
  reasons: ['未通过扣非检查'],
  checks: [{ ok: true }],
  dd: -12,
}
const dossier = {
  symbol,
  source: 'fixture',
  timing,
  reports: [{ period: '2025-09-30', roe: 3, adjusted: -111, profit: 222 }],
  checkpoints: ['继续核对'],
}
test('review starts strictly after creation in the exchange time zone, never on stale prices', () => {
  assert.equal(marketDay('usAAPL', start), '2025-12-31')
  assert.equal(marketDay('sz000525', start), '2026-01-01')
  const review = createReview(dossier, { id: 'sh510300' }, start + 5 * day)
  assert.equal(review.created, date(5))
  assert.equal(review.origin.adjusted, -111)
  const stock = bars(68, (i) => (i < 6 ? 120 : i === 11 ? 110 : 100))
  const index = bars(68, (i) => (i === 11 ? 105 : 100))
  const partial = advanceReview(review, stock, index, date(10))
  assert.equal(partial.results.length, 0)
  assert.equal(partial.start, date(6))
  const score = advanceReview(partial, stock, index, date(11))
  assert.deepEqual(
    score.results.map((r) => [r.h, r.end, r.roi, r.excess]),
    [[5, date(11), 10, 5]],
  )
  const final = advanceReview(score, stock, index)
  assert.equal(final.results.length, 3)
  assert.equal(final.results[0].comparison, 5)
  assert.equal(final.results[1].roi, 0)
  assert.equal(review.results.length, 0)
  assert.deepEqual(final.origin, review.origin)
  const corrected = advanceReview(final, bars(70), bars(70))
  assert.deepEqual(corrected.results, final.results)
  assert.equal(
    createReview({ ...dossier, timing: { ...timing, state: 'paused' } }, null, start + 5 * day),
    null,
  )
})
test('review does not silently substitute nonmatching benchmark dates or recalculate shifted horizons', () => {
  const book = createReview(dossier, { id: 'sh510300' }, start + 5 * day)
  const a = advanceReview(
    book,
    bars(20),
    bars(20).filter((x) => x.date !== date(6)),
  )
  assert.equal(a.results[0].comparison, null)
  assert.equal(a.results[0].excess, null)
  const b = advanceReview(a, bars(20), bars(20))
  assert.equal(b.results[0].excess, 0)
  assert.ok(advanceReview(a, bars(23).slice(3), []).warning)
  assert.ok(
    advanceReview(
      a,
      bars(23).filter((x) => x.date !== date(6)),
      [],
    ).warning,
  )
  assert.ok(
    advanceReview(
      a,
      bars(23).filter((x) => x.date !== date(8)),
      [],
    ).warning,
  )
  assert.deepEqual(advanceReview(a, bars(10), []), a)
})
test('alerts distinguish missing values, new reports and changed falsification conditions', () => {
  const a = {
    ...timing,
    period: '2025-09-30',
    roe: 3,
    growth: 4,
    operating: 2,
    adjusted: -10,
    trend: true,
  }
  const next = { ...a, period: '2025-12-31', operating: -2, growth: -25, trend: false, adjusted: 0 }
  assert.deepEqual(conditionDiff(a, next), [
    '新财报披露',
    '经营现金流转负',
    '归母同比降至 -20% 或以下',
    '中期趋势未通过',
  ])
  assert.deepEqual(conditionDiff(next, next), [])
  assert.deepEqual(conditionDiff(a, { ...a, operating: null, adjusted: null }), [])
  assert.deepEqual(conditionDiff(a, { ...a, adjusted: 1 }), ['累计扣非利润转正'])
  assert.deepEqual(conditionDiff(next, { ...a, period: next.period, date: date(0) }), [])
  assert.deepEqual(
    conditionDiff({ ...a, subscription: '开放申购' }, { ...a, subscription: '暂停申购' }),
    ['申购限制变化'],
  )
})
test('Spearman IC averages ties and is undefined without dispersion', () => {
  assert.deepEqual(midRanks([9, 8, 9, 6, 9]), [4, 2, 4, 1, 4])
  assert.equal(spearman([1, 2, 3], [3, 2, 1]), -1)
  assert.equal(spearman([2, 2, 3], [0, 0, 1]), 1)
  assert.equal(spearman([0, 0, 0], [1, 2, 3]), null)
  assert.equal(spearman([0, 1, 2], [1, 2]), null)
})
test('incomplete forward returns cannot promote the next stocks or rescue a group', () => {
  const scores = Array.from({ length: 20 }, (_, i) => i)
  const out = rankOutcome(scores, scores)
  assert.equal(out.topN, 4)
  assert.equal(out.ic, 1)
  assert.equal(out.top, 17.5)
  assert.equal(out.edge, 8)
  assert.equal(out.bottom, 1.5)
  const partial = rankOutcome(
    scores,
    scores.map((i) => (i > 17 ? null : i)),
  )
  assert.equal(partial.paired, 18)
  assert.equal(partial.topPaired, 2)
  assert.equal(partial.edge, null)
  assert.equal(partial.top, null)
  assert.equal(
    rankOutcome(
      scores,
      scores.map(() => null),
    ).ic,
    null,
  )
  assert.equal(rankOutcome(scores, scores.slice(2)), null)
})
const table = (len) =>
  new Map(
    Array.from({ length: 19 }, (_, k) => [
      's' + k,
      bars(len, (i) => 100 + Math.sin((i + k) / 5) * 3 + (i * k) / 100),
    ]),
  )
test('changing future prices never changes the current score, and overlapping schedules are separated', async () => {
  const series = table(281),
    grid = seriesGrid(series)
  const cut = seriesGrid(table(110))
  assert.deepEqual(crossSection(grid, 109), crossSection(cut, 109))
  assert.deepEqual(crossSection(grid, 60), [])
  const audit = await factorHistory(grid, 'cn')
  for (const type of Object.values(audit.styles)) {
    if (type.shifts.length) {
      const worst = type.shifts.reduce((a, b) => (a.worst <= b.worst ? a : b))
      assert.equal(type.robustness.worstPeriod.edge, worst.worst)
      assert.equal(type.robustness.worstPeriod.end, worst.worstPeriod.end)
    }
  }
  const a = audit.styles['综合']
  assert.equal(a.shifts.length, 21)
  assert.equal(a.robustness.schedules, 21)
  assert.equal(a.rows[0].start, date(64))
  assert.equal(a.rows[0].end, date(84))
  assert.ok(a.rows.every((x, i, arr) => !i || x.start > arr[i - 1].end))
  assert.equal(audit.factors.length, 5)
  assert.equal(await factorHistory(grid, 'gp'), null)
})
const candidates = Array.from({ length: 19 }, (_, i) => ({
  symbol: 's' + i,
  date: date(94),
  trend: i,
  pe: 10 + i,
  periods: { 12: { sharpe: i + 1, vol: 10, dd: -8, roi: i } },
  grades: [i, 10, 20, 30, 40, 50, 60, 70, 80],
  fin: { period: '2025-09-30', roe: 5 + i, sector: '测试', adjusted: 4, profit: 5 },
}))
test('full rankings remain fixed until enough new sessions have been observed; mode sensitivity is relative to the whole pool', () => {
  const grid = seriesGrid(table(95))
  const original = updatedRecord(null, grid, candidates, 'cn', start + 95 * day)
  assert.equal(original.pending.symbols.length, 19)
  assert.equal(original.pending.day, date(95))
  const fresh = structuredClone(candidates)
    .reverse()
    .map((r, i) => ({ ...r, trend: -i, fin: { ...r.fin, roe: -10 } }))
  const middle = updatedRecord(original, seriesGrid(table(105)), fresh, 'cn', start + 106 * day)
  assert.equal(middle.pending.observed, 8)
  assert.deepEqual(middle.pending.byStyle, original.pending.byStyle)
  const end = updatedRecord(middle, seriesGrid(table(117)), fresh, 'cn', start + 117 * day)
  assert.equal(end.cohorts.length, 1)
  assert.equal(end.cohorts[0].start, date(96))
  assert.equal(end.cohorts[0].end, date(116))
  assert.equal(end.cohorts[0].byMode['质量'].n, 19)
  assert.equal(original.cohorts.length, 0)
  assert.equal(stylesFor('gp').length, 3)
  const stability = sensitivity(candidates, 'cn')
  assert.equal(Object.keys(stability.get('s0').ranks).length, 6)
  assert.equal(stability.get('s18').top, 6)
  assert.ok(drivers(candidates[0], '成长', 'cn').strong.length)
})
