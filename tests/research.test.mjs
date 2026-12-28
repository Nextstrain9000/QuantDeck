import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { joinReports, evaluateManager } from '../server/fundamentals.mjs'
import { changes } from '../server/research.mjs'
import { rank, modes, weights, passes } from '../shared/rank.mjs'
import { median, diversify, signal, peers } from '../shared/insight.mjs'
import { due, briefing } from '../server/briefing.mjs'

const now = Date.parse('2026-12-25T09:02:00Z')
const main = {
  SECUCODE: '300750.SZ',
  SECURITY_CODE: '300750',
  REPORTDATE: '2026-09-30',
  NOTICE_DATE: '2026-10-23',
  BOARD_NAME: '电池',
  WEIGHTAVG_ROE: 18,
  PARENT_NETPROFIT: 100,
}
const cash = { ...main, REPORT_DATE: main.REPORTDATE, NETCASH_OPERATE: 109, CONSTRUCT_LONG_ASSET: 20 }
test('financial joins match both issuer and statement date and exclude unpublished reports', () => {
  const older = { ...main, REPORTDATE: '2025-09-30', WEIGHTAVG_ROE: 16 }
  const later = { ...main, REPORTDATE: '2026-12-31', NOTICE_DATE: '2027-01-20' }
  const r = joinReports(
    [
      [older, main, later],
      [
        cash,
        { ...cash, SECUCODE: '600519.SH', NETCASH_OPERATE: 0 },
        { ...cash, REPORT_DATE: '2026-06-30', NETCASH_OPERATE: 10 },
      ],
      [],
      [],
    ],
    now,
  ).sz300750
  assert.equal(r.length, 2)
  assert.equal(r[0].roeChange, 2)
  assert.equal(r[0].free, 89)
  assert.equal(r[0].conversion, 1.09)
  assert.equal(r[1].operating, null)
  assert.equal(r[1].stale, true)
  const bank = joinReports([[{ ...main, BOARD_NAME: '银行Ⅱ' }], [cash]], now).sz300750[0]
  assert.equal(bank.bank, true)
  assert.equal(bank.free, null)
  assert.equal(bank.conversion, null)
})
const prices = (xs) =>
  xs.map((price, i) => ({
    price,
    date: new Date(now - (xs.length - i - 1) * 86400000).toISOString().slice(0, 10),
  }))
const entry = prices([...Array(50).fill(90), ...Array(18).fill(100), 98, 102])
const add = prices([...Array(44).fill(90), 110, ...Array(24).fill(98), 103])
const quality = { bank: false, profit: 100, adjusted: 95, roe: 15, growth: 12, operating: 150 }
test('entry and add are distinct and risk overrides eligibility', () => {
  assert.equal(signal(entry, {}, now).state, 'entry')
  assert.equal(signal(add, { fin: quality, requiresReport: true }, now).state, 'add')
  const weak = signal(add, { fin: { ...quality, operating: -100 } }, now)
  assert.equal(weak.state, 'risk')
  assert.equal(weak.checks[2].ok, false)
  assert.match(weak.reasons.join(' '), /现金流为负/)
  assert.notEqual(signal(entry, { requiresReport: true }, now).state, 'entry')
  assert.equal(signal(entry, { fin: { ...quality, operating: -100, bank: true } }, now).state, 'entry')
  assert.equal(signal(prices([...Array(69).fill(100), 85]), {}, now).state, 'risk')
  assert.equal(signal(add, {}, now + 10 * 86400000).state, 'paused')
  assert.equal(signal(add, { cash: true }, now).state, 'paused')
})
const sample = Array.from({ length: 12 }, (_, i) => ({
  symbol: 'x' + i,
  name: '样本' + i,
  action: '继续观察',
  date: '2026-12-25',
  trend: i,
  pe: i + 8,
  pb: 2 - i / 20,
  fin: {
    ...quality,
    sector: i < 5 ? '银行' : i < 10 ? '半导体' : '电池',
    period: '2026-09-30',
    bank: i < 5,
    roe: i + 10,
    revenueGrowth: i * 2,
    conversion: 1,
    free: 100,
  },
  periods: { 12: { sharpe: 1 + i, dd: -8, roi: i, vol: 5 } },
}))
test('same industry only, financial companies use PB, sparse samples neutral, stable rotation', () => {
  for (const mode of modes)
    assert.equal(
      weights(mode, true, true).reduce((a, b) => a + b),
      100,
    )
  assert.equal(median([null, 1, 7, 3, 5]), 4)
  const r = rank(sample, 12, '综合', true, true)
  const bank = r.find((x) => x.symbol === 'x4')
  assert.equal(peers(sample, bank).metric, 'PB')
  assert.equal(bank.grades[5], 100)
  assert.equal(bank.grades[8], 50)
  assert.equal(r.find((x) => x.symbol === 'x11').grades[5], 50)
  const hi = r.find((x) => x.symbol === 'x5')
  assert.equal(hi.grades[5], 100)
  assert.ok(passes(hi, { theme: '科技成长', roe: 12, positive: true }))
  assert.ok(!passes(bank, { positive: true }))
  const first = diversify(r, true).slice(0, 3)
  assert.equal(new Set(first.map((x) => x.fin.sector)).size, 3)
  assert.equal(first[0].score, r[0].score)
})
test('manager team: avoid attributing performance before the team began', () => {
  const bars = prices(Array.from({ length: 220 }, (_, i) => (i < 50 ? 500 - i : 100 + i)))
  const team = { start: bars[50].date, team: '组合', days: 170, end: null }
  const m = evaluateManager([team], { bars, name: '测试指数', type: '指数' })
  assert.equal(m.n, 170)
  assert.equal(m.dd, 0)
  assert.equal(m.positive, 100)
  assert.ok(m.notes.some((t) => t.includes('跟踪误差')))
  assert.equal(evaluateManager([{ ...team, start: bars[200].date }], { bars }).sharpe, null)
  assert.equal(evaluateManager([], { bars }), null)
})
test('monitor skips first scan, duplicates and missing data, detects reports and manager transitions', () => {
  const before = { state: 'wait', label: '继续观察', period: '2026-06-30', team: '2024-01-01' }
  assert.deepEqual(changes(null, before), [])
  assert.deepEqual(changes(before, before), [])
  assert.deepEqual(changes(before, { state: 'paused' }), [])
  assert.deepEqual(
    changes(before, {
      ...before,
      state: 'add',
      label: '补仓观察',
      period: '2026-09-30',
      team: '2026-10-01',
    }),
    ['补仓观察', '新财报披露', '管理团队变更'],
  )
})
test('China close briefing is disabled before 16:30 and requires same-day coverage', () => {
  assert.equal(due(now, ''), true)
  assert.equal(due(now - 3600000, ''), false)
  assert.equal(due(now, '2026-12-25'), false)
  assert.equal(due(now + 86400000, ''), false)
  const rows = Array.from({ length: 300 }, (_, i) => ({ ...sample[i % 12], symbol: 's' + i }))
  const batch = { rows, total: 300, updated: now }
  assert.equal(briefing(batch, now).evidence.coverage, 300)
  assert.equal(briefing({ ...batch, rows: rows.slice(0, 209) }, now), undefined)
  assert.equal(briefing({ ...batch, busy: true }, now), undefined)
  assert.equal(briefing(batch, now + 3 * 86400000), undefined)
})
test('AI event explanations require opt-in, pin the server endpoint and deduplicate threshold events', async (t) => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'research-ai-test-'))
  process.env.DATA_DIR = dir
  delete process.env.ALERT_WEBHOOK
  delete process.env.AI_ENDPOINT
  delete process.env.AI_MODEL
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const { change, check, db } = await import('../server/store.mjs')
  await assert.rejects(change({ type: 'automatedAI', enabled: true }))
  process.env.AI_ENDPOINT = 'http://127.0.0.1:42000/v1/chat/completions'
  process.env.AI_MODEL = 'test-model'
  process.env.AI_PROTOCOL = 'chat'
  let calls = 0
  const q = [
    '1',
    '测试股票',
    '600519',
    '144',
    '143',
    '140',
    ...Array(24).fill(''),
    '20261225151713',
    '1',
    '0.70',
    '145',
    '138',
  ]
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (url.startsWith('https://qt.gtimg.cn')) return new Response('v_sh600519="' + q.join('~') + '";')
    assert.equal(url, process.env.AI_ENDPOINT)
    assert.equal(JSON.parse(opts.body).model, 'test-model')
    assert.match(opts.body, /触发原因/)
    calls++
    return Response.json({ choices: [{ message: { content: '已核验触发条件' } }] })
  })
  for (const enabled of [false, true]) {
    await change({ type: 'automatedAI', enabled })
    await change({ type: 'alert', symbol: 'sh600519', op: 'above', threshold: enabled ? 140 : 135 })
    await check()
    await check()
    await new Promise((r) => setTimeout(r, 20))
    assert.equal(calls, Number(enabled))
  }
  assert.equal(db.events[0].analysis, '已核验触发条件')
  assert.equal(db.events.length, 2)
  await change({ type: 'daily', enabled: true })
  assert.equal(db.daily, true)
})

import { teamPeers } from '../server/fundamentals.mjs'
test('fund comparisons exclude periods inherited from earlier managers and missing peer data', () => {
  const source = {
    date: '2026-12-25',
    rows: [
      { title: '1N', syl: '12', avg: '2', rank: '1', sc: '100' },
      { title: '6Y', syl: '0', avg: '-4', rank: '12', sc: '75' },
      { title: '3Y', syl: '7', avg: '', rank: '2', sc: '85' },
    ],
  }
  const peer = teamPeers({ start: '2026-05-01' }, source)
  assert.equal(peer.length, 1)
  assert.equal(peer[0].label, '近6月')
  assert.equal(peer[0].edge, 4)
})
