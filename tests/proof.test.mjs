import test from 'node:test'
import assert from 'node:assert/strict'
import { checkFilings, reconcile } from '../server/filings.mjs'
import { components, conflict, proofLines, fiscalKey } from '../shared/proof.mjs'
import { earningsBridge } from '../shared/accounting.mjs'
import { valuationStudy } from '../shared/expectations.mjs'
import { evaluateCase } from '../shared/evidence.mjs'
const regular = '归属于上市公司股东的净利润'
const recurring = '归属于上市公司股东的扣除非经常性损益的净利润'
const ticker = '000525'
const annual = { period: '2025-12-31', profit: -14.2, adjusted: -16.33 }
const current = { period: '2026-09-30', profit: 10.21, adjusted: -3.52 }
const prior = { period: '2025-09-30', profit: -2.11, adjusted: -6.99 }
const file = '2025年年度报告全文'
const header = '2025|年|2024|年|本年比上年增减|2023|年'
const ids = ['第二节 公司简介', '公司信息', '股票简称', '某某', '股票代码', ticker].join('|')
const table = [
  header,
  regular,
  '（元）',
  '-14.20',
  '-0.05',
  '-28,300.00%',
  '1.09',
  recurring,
  '（元）',
  '-16.33',
  '11.01',
  '-248.32%',
  '-1.08',
].join('|')
test('annual report needs the correct issuer, year order, unit and no ambiguous restatement', () => {
  const scan = (page = table, issuer = ids, cover = file) =>
    reconcile([cover, '', '', '', '', '释义栏 股票代码：000525', issuer, page], ticker, annual)
  const ok = scan()
  assert.equal(ok.profitPage, 8)
  assert.deepEqual(ok.values, { profit: -14.2, adjusted: -16.33 })
  for (const bad of [
    scan(table, ''),
    scan(table, '股票简称|某某|股票代码|000525'),
    scan(table, ids, file + '证券代码：600001'),
    scan(table, ids, '2026年年度报告'),
    scan(table.replace('本年比', '调整前|调整后|本年比')),
    scan(table.replace('2024', '2021')),
    scan(table.replace('（元）', '')),
    scan(table.replace('28,300', '28,30')),
  ])
    assert.equal(bad, null)
})
test('third-quarter YTD uses the second amount despite comma-grouped percentage changes', () => {
  const row = [
    '证券代码',
    ticker,
    '2025年第三季度报告',
    '单位：元',
    regular,
    '-2.23',
    '-1,200.43%',
    '-2.11',
    '-1,115.05%',
    recurring,
    '1.23',
    '+2,210.90%',
    '−6.99',
    '不适用',
  ].join('|')
  assert.deepEqual(reconcile([row], ticker, prior).values, { profit: -2.11, adjusted: -6.99 })
  assert.equal(reconcile([row.replace('−6.99', '')], ticker, prior), null)
  assert.equal(reconcile([row.replace('-1,200.43%', '-1,200.43')], ticker, prior), null)
  assert.equal(reconcile([row], ticker, current), null)
})
test('first quarter and interim comparisons never substitute the previous year for YTD', () => {
  const row = [
    '公司代码：000525',
    '单位：元',
    '币种：人民币',
    '本报告期（1－6月）',
    '上年同期',
    '本报告期比上年同期增减变动幅度(%)',
    regular,
    '10|.21',
    '55.00',
    '-81.44',
    recurring,
    '-3.52',
    '11.45',
    '-130.74',
  ].join('|')
  assert.deepEqual(reconcile([row], ticker, { ...current, period: '2026-06-30' }).values, {
    profit: 10.21,
    adjusted: -3.52,
  })
  assert.equal(reconcile([row], ticker, current), null)
  assert.equal(
    reconcile([row.replace('人民币', '美元')], ticker, { ...current, period: '2026-06-30' }),
    null,
  )
  const title = '测试公司2026年第一季度报告'
  const a = title + '1/9|' + row.replace('（1－6月）', '').replace('扣除非经常性损益的净利润', '扣除')
  const b = title + '2/9|非经常性损益的净利润|经营活动'
  assert.equal(reconcile([a, b], ticker, { ...current, period: '2026-03-31' }).profitPage, 1)
  assert.equal(
    reconcile([a, b.replace('测试', '别的')], ticker, { ...current, period: '2026-03-31' }),
    null,
  )
})
test('bank statement in millions requires a continuous section and three labelled annual columns', () => {
  const a = '证券代码：000525|2025年年度报告'
  const b = '第二章会计数据和财务指标|货币单位：人民币百万元|项目|2025年|2024年|2023年|本年同比增减'
  const c =
    '第二章会计数据和财务指标|归属于本行股东的净利润|100|102|123|(2.0%)|扣除非经常性损益后归属于本行股东的净利润|86|87|120|(1.1%)'
  const report = { ...annual, profit: 1e8, adjusted: 86e6 }
  assert.equal(reconcile([a, b, c], ticker, report).discrepancies, undefined)
  assert.equal(reconcile([a, b, c], ticker, report).values.adjusted, 86e6)
  assert.equal(reconcile([a, b.replace('2023年', ''), c], ticker, report), null)
  assert.equal(reconcile([a, b, '', c], ticker, report), null)
})
function dossier(reports = [current, { period: '2026-06-30' }, annual, prior]) {
  return {
    symbol: 'sz000525',
    reports,
    bridge: earningsBridge(reports),
    timing: { date: '2026-11-01', label: '观察', reasons: [], checks: [] },
  }
}
const doc = (r) => ({
  date: r.period,
  check: { profitPage: 2, values: { profit: r.profit, adjusted: r.adjusted } },
})
test('recompute both rolling profits from verified pages down to a cent, without any other quarter', async () => {
  const d = dossier()
  const { proof } = await checkFilings(d, (_, r) => doc(r))
  assert.equal(proof.state, 'verified')
  assert.equal(proof.matched, 3)
  assert.deepEqual(
    proof.rows.map((r) => r.sign),
    [1, 1, -1],
  )
  assert.deepEqual(proof.totals, { profit: -1.88, adjusted: -12.86 })
  assert.match(proofLines(proof).join(' '), /减 2025-09-30/)
  const only = await checkFilings(dossier([annual]), (_, r) => doc(r))
  assert.equal(only.proof.matched, 1)
  assert.equal(only.proof.totals.adjusted, -16.33)
  assert.deepEqual(components([]), [])
  assert.equal((await checkFilings(dossier([]))).proof, null)
})
test('missing sources remain partial, never zero, and later disclosures cannot clear a risk gate', async () => {
  const one = await checkFilings(dossier([current]), (_, r) => doc(r))
  assert.equal(one.proof.state, 'partial')
  assert.equal(one.proof.totals, null)
  const missing = await checkFilings(dossier(), (_, r) => {
    if (r === annual) throw Error('offline')
    return doc(r)
  })
  assert.equal(missing.proof.matched, 2)
  assert.equal(missing.proof.totals, null)
  assert.equal(conflict(missing), false)
  const late = await checkFilings(dossier(), (_, r) =>
    r === prior ? { ...doc(r), date: '2026-11-02' } : doc(r),
  )
  assert.equal(late.proof.state, 'later')
  assert.equal(late.proof.totals, null)
  assert.equal(conflict(late), true)
})
test('a one-cent difference in the old period blocks conclusions even when the current filing agrees', async () => {
  const d = dossier()
  const checks = await checkFilings(d, (_, r) => doc(r === prior ? { ...r, adjusted: -6.98 } : r))
  assert.equal(checks.proof.state, 'disputed')
  assert.equal(checks.proof.rows[0].state, 'verified')
  assert.equal(checks.proof.rows[2].differences[0].feed, -6.99)
  assert.equal(conflict(checks), true)
  assert.match(valuationStudy(d, [{}], null, checks.filing, checks.proof).error, /暂停/)
  assert.match(evaluateCase(d, null, checks.filing, null, null, checks.proof).headline, /差异/)
  assert.notEqual(
    fiscalKey(d.reports),
    fiscalKey([current, { period: '2026-06-30' }, annual, { ...prior, profit: 0 }]),
  )
  d.bridge.ttm.adjusted = 0
  assert.equal((await checkFilings(d, (_, r) => doc(r))).proof.state, 'disputed')
})

import { evidencePoint, evidenceChanges, watchText } from '../shared/decision-watch.mjs'
test('smart monitors report a change of filing reliability once and withhold old forecasts during a dispute', () => {
  const d = dossier()
  const read = (state) => evidencePoint(d, { proof: { state, matched: 0, rows: [{}, {}, {}] } })
  const open = evidenceChanges(undefined, read('verified'))
  assert.equal(open.changes.length, 0)
  const trouble = evidenceChanges(
    { ...open.saved, value: { multiple: 10, required: 1 } },
    read('disputed'),
  )
  assert.equal(trouble.changes.length, 1)
  assert.equal(trouble.saved.proof.blocked, true)
  assert.equal(evidenceChanges(trouble.saved, read('disputed')).changes.length, 0)
  const missing = evidenceChanges(trouble.saved, read('partial'))
  assert.equal(missing.saved.proof.blocked, true)
  assert.equal(watchText(missing.saved).length, 1)
  const checked = evidenceChanges(missing.saved, read('verified'))
  assert.match(checked.changes[0], /重新核对/)
  assert.equal(checked.saved.proof.blocked, false)
})
