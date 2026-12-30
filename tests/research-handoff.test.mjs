import assert from 'node:assert/strict'
import test from 'node:test'
import { fiscalKey } from '../shared/proof.mjs'
import { answerWarnings } from '../shared/interpret.mjs'
import { requestText } from '../shared/conversations.mjs'
import { instrumentContext, prepareResearch } from '../shared/research/context.mjs'
import { snapshotKey, studyMatches, StudyChanged } from '../shared/research/snapshot.mjs'
const symbol = 'sz000525'
const date = '2026-12-29'
const question = '按五年、年化 12% 的假设，现价需要多少盈利？'
const settings = { customHurdle: { years: 5, hurdle: 0.12 } }
function example() {
  const reports = ['2026-09-30', '2026-06-30', '2026-03-31', '2025-12-31', '2025-09-30'].map(
    (period, i) => ({ period, profit: i, adjusted: -i - 1 }),
  )
  const d = {
    name: '红太阳',
    symbol,
    timing: { date, price: 5.47, state: 'wait', label: '观察' },
    reports,
  }
  const s = {
    symbol,
    date,
    report: reports[0].period,
    snapshot: snapshotKey(d),
    fiscalKey: fiscalKey(reports),
    outline: { headline: '观察', supporting: [], opposing: [], next: [], caveats: [] },
    proof: {
      state: 'verified',
      matched: 3,
      rows: [0, 3, 4].map((i) => ({
        ...reports[i],
        sign: i === 4 ? -1 : 1,
        page: i + 1,
        state: 'verified',
      })),
      totals: { profit: -1, adjusted: 0 },
    },
    lens: { date, cap: 1e9, exits: [10, 15, 20], multiple: 12, base: 1e8, recurring: 1e8, metric: 'PE' },
  }
  return { d, s }
}
test('research handoff validates five original reports, then compresses only outbound model context', () => {
  const { d, s } = example()
  const input = JSON.parse(JSON.stringify(instrumentContext(symbol, d, settings)))
  const { study, material } = prepareResearch(input, s, question, [], true)
  assert.equal(input.dossier.reports.length, 5)
  assert.equal(study.lens.defaults.hurdle, 0.12)
  for (const quick of [true, false]) {
    const prompt = requestText(question, material, [], quick)
    const sent = JSON.parse(prompt.split('研究资料\n')[1].split('\n本轮问题')[0])
    assert.equal(sent.dossier.reports.length, quick ? 1 : 3)
    assert.equal(sent.verification.proof.rows[2].period, '2025-09-30')
    assert.equal(sent.verification.reverseValuation.annualPriceHurdlePct, 12)
    assert.equal(sent.verification.reverseValuation.years, 5)
    assert.equal(sent.verification.reverseValuation.requiredCNY, Math.round((1e9 * 1.12 ** 5) / 15))
    assert.ok(prompt.startsWith('本轮唯一研究对象为证券「红太阳'))
  }
  assert.equal(s.lens.defaults, undefined)
  assert.equal(studyMatches(input.dossier, s), true)
})
test('a correction, missing previous year, mismatched nameplate or revised close stops handoff before generation', () => {
  const { d, s } = example()
  for (const update of [
    (x) => {
      x.reports.length = 3
    },
    (x) => {
      x.reports[4].adjusted++
    },
    (x) => {
      x.timing.price++
    },
    (x) => {
      x.timing.date = '2026-12-30'
    },
    (x) => {
      x.symbol = 'sh600519'
    },
  ]) {
    const next = structuredClone(d)
    update(next)
    assert.throws(() => prepareResearch({ dossier: next }, s, question, [], false), StudyChanged)
  }
  assert.throws(
    () =>
      prepareResearch(instrumentContext(symbol, d, settings), { ...s, lens: null }, question, [], false),
    /停止提交/,
  )
  assert.throws(() => instrumentContext('sh600519', d), /标的/)
})
test('a fund team change or subscription closure invalidates the cached study on the same NAV date', () => {
  const d = {
    symbol: 'f110022',
    reports: [],
    timing: { date, price: 1 },
    fund: { status: '开放申购' },
    team: { current: { team: '甲', start: '2025-01-01' } },
  }
  const s = { date, symbol: d.symbol, snapshot: snapshotKey(d) }
  assert.equal(studyMatches(d, s), true)
  d.fund.status = '暂停申购'
  assert.equal(studyMatches(d, s), false)
  d.fund.status = '开放申购'
  d.team.current.team = '乙'
  assert.equal(studyMatches(d, s), false)
})
test('follow-up scenarios stay with one instrument, while gates override a strong price signal', () => {
  const { d, s } = example()
  const prev = instrumentContext(symbol, d, settings)
  assert.deepEqual(instrumentContext(symbol, d, {}, prev).customHurdle, settings.customHurdle)
  assert.equal(instrumentContext(symbol, d, { event: { id: 'a' } }, prev).customHurdle, undefined)
  assert.equal(
    instrumentContext('sh600519', { ...d, symbol: 'sh600519' }, {}, prev).customHurdle,
    undefined,
  )
  const ready = { ...d, timing: { ...d.timing, state: 'entry', label: '建仓观察' } }
  for (const issue of [
    { entry: { state: 'watch' } },
    { proof: { ...s.proof, state: 'disputed' } },
    { partial: true },
  ]) {
    assert.match(answerWarnings('红太阳建议立即建仓', ready, issue).join(), /冲突/)
  }
})
