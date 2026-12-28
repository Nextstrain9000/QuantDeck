import { test } from 'node:test'
import assert from 'node:assert/strict'
import { purchaseClass, withPurchase } from '../shared/insight.mjs'
import { passes, ruleName } from '../shared/rank.mjs'
import { selectResearch, screenExplanation } from '../shared/selection.mjs'
import { namedInstrument, alertMaterial, screenIntent } from '../shared/conversations.mjs'

const date = '2026-12-25'
const now = Date.parse(date)
const open = '开放申购 开放赎回'
const limited = '限大额 (单日累计购买上限2.00万元) 开放赎回'
const closed = '暂停申购 开放赎回'
test('the same fund gate applies to details, selection and subscriptions, including missing status', () => {
  const timing = {
    state: 'entry',
    label: '建仓观察',
    financeOK: true,
    checks: [{ name: '建仓观察', ok: true }],
    reasons: ['趋势成立'],
  }
  for (const tags of [
    closed,
    '暂停申购 暂停赎回',
    '暂停购买',
    '申赎状态待核实',
    '封闭期',
    '',
    undefined,
  ]) {
    const result = withPurchase(timing, tags)
    assert.equal(result.state, 'wait')
    assert.equal(result.financeOK, false)
    assert.equal(
      result.checks.some((x) => x.ok),
      false,
    )
    assert.equal(passes({ purchase: tags }, { open: true }), false)
    assert.equal(withPurchase({ ...timing, state: 'risk' }, tags).state, 'risk')
  }
  assert.equal(timing.checks[0].ok, true)
  for (const tags of [open, limited]) {
    assert.equal(withPurchase(timing, tags).state, 'entry')
    assert.equal(passes({ purchase: tags }, { open: true }), true)
  }
  assert.equal(purchaseClass(limited), '限大额')
  assert.match(ruleName({ scope: 'gp', mode: '稳健', months: 12, filters: { open: true } }), /可申购/)
})
test('eligible funds are distinguished from top performers with suspended sales', () => {
  const list = [closed, limited, open].map((purchase, i) => ({
    purchase,
    score: 99 - i,
    date,
    name: '产品' + i,
    action: '建仓观察',
  }))
  const query = '推荐可申购的基金'
  const advice = selectResearch(list, screenIntent(query), query, now)
  assert.deepEqual(
    advice.picks.map((r) => r.name),
    ['产品1', '产品2'],
  )
  assert.match(screenExplanation(advice.screen), /产品0.*暂停申购/)
  assert.equal(selectResearch(list, screenIntent(query), query + '仅开放申购', now).picks.length, 1)
})
test('a higher score cannot override a financial, freshness or risk veto in screening', () => {
  const base = { name: '样本', score: 80, date, action: '建仓观察', fin: { sector: '半导体' } }
  const rows = [
    { ...base, name: '亏损', score: 96, action: '风险复核', reason: '扣非为负。' },
    { ...base, date: '2026-11-01' },
    { ...base, fin: { sector: '银行' } },
    { ...base, financeOK: false },
    { ...base, fin: { ...base.fin, stale: true } },
    base,
  ]
  const q = '寻找科技股机会'
  const result = selectResearch(rows, screenIntent(q), q, now)
  assert.equal(result.screen.pool, 5)
  assert.equal(result.screen.exclusions, 4)
  assert.match(screenExplanation(result.screen), /亏损.*扣非为负/)
  assert.deepEqual(result.picks, [base])
  assert.deepEqual(selectResearch(rows, screenIntent(q), q + '风险复核', now).picks, [rows[0]])
})
test('unrelated short text never becomes a public symbol lookup and long alerts retain valid structured data', () => {
  for (const q of ['再说具体点？', '请帮我看一下', '个人隐私', '我的电话', '多谢啦'])
    assert.equal(namedInstrument(q), '')
  const item = JSON.parse(
    alertMaterial('风险提示', '原条件解除', {
      symbol: 'sz000525',
      previous: { period: date },
      timing: { date },
      fin: { data: 'x'.repeat(8000) },
    }),
  )
  assert.equal(item.symbol, 'sz000525')
  assert.equal(item.previous.period, date)
  assert.equal(item.timing.date, date)
  assert.equal(item.partial, true)
})

import { worstPeriod, worstText } from '../shared/factors.mjs'
test('the worst eligible period is chosen by excess, excludes unscored dates and does not conflate raw return', () => {
  const cases = [
    { ic: 0, edge: null },
    { ic: null, edge: -80 },
    {
      ic: -0.04,
      edge: -11.34427,
      top: -13.6788,
      mean: -2.3345,
      topPaired: 59,
      paired: 298,
      start: '2026-06-23',
      end: '2026-07-21',
    },
    { ic: -0.1, edge: -1, top: -40, mean: -39 },
  ]
  const w = worstPeriod(cases)
  assert.equal(w.edge, -11.3443)
  assert.match(worstText(w), /06-23.*07-21.*59.*-13.68%.*298.*-2.33%.*-11.34 个百分点/)
  assert.equal(worstText(worstPeriod([])), '')
  assert.equal(cases[0].ic, 0)
})
import { requestText } from '../shared/conversations.mjs'
import { drawdownWarnings } from '../shared/interpret.mjs'
test('a trailing-period drawdown and a current decline are distinct in the prompt and in answer checks', () => {
  const sample = {
    name: '测试股票',
    symbol: 'sh600002',
    dd: -39.9,
    near: { ma20: 12, ma60: 14, close: 10, drawdown60: -28.88 },
    peer: { metric: 'PE', median: 18, count: 2 },
  }
  const raw = { candidates: [sample], screen: { examples: [sample] } }
  const prompt = requestText('择时', JSON.stringify(raw), [], true)
  assert.ok(
    prompt.includes('区间最大回撤百分数":-39.9') && prompt.includes('当前距60日高点百分数":-28.88'),
  )
  assert.ok(!prompt.includes('"dd"') && !prompt.includes('"median":18'))
  assert.equal(drawdownWarnings('测试股票因回撤15%被排除', [sample]).length, 1)
  assert.equal(drawdownWarnings('测试股票当前回撤-39.9%', [sample]).length, 1)
  assert.equal(drawdownWarnings('测试股票区间最大回撤是-28.88%', [sample]).length, 1)
  assert.deepEqual(
    drawdownWarnings('测试股票区间最大回撤-39.90%，当前回撤28.9%。测试股票触发15%回撤阈值。', [sample]),
    [],
  )
})
import { parseCSI300 } from '../server/markets.mjs'
test('the publisher index feed rejects synthetic boundary, weekend, stale, future and cross-index rows', () => {
  const row = {
    indexCode: '000300',
    tradeDate: '20261225',
    open: 4000,
    high: 4060,
    low: 3890,
    close: 3950,
    tradingVol: 99,
  }
  const bars = parseCSI300(
    [
      row,
      row,
      { ...row, tradeDate: '20261224' },
      { ...row, tradeDate: '20261221' },
      { ...row, tradeDate: '20261226' },
      { ...row, tradeDate: '20261229' },
      { ...row, indexCode: '000001', tradeDate: '20261223' },
      { ...row, high: 45, tradeDate: '20261222' },
    ],
    '20261221',
    '20261228',
  )
  assert.deepEqual(
    bars.map((x) => x.date),
    ['2026-12-24', '2026-12-25'],
  )
  assert.equal(bars[1].source, '中证指数')
  assert.throws(() => parseCSI300([row, { ...row, close: 3949 }], '20261221', '20261228'), /冲突/)
})
import { relativeMultiple, multipleWarnings } from '../shared/interpret.mjs'
test('relative premiums are computed before prompting and a reversed AI comparison is marked', () => {
  const x = {
    symbol: 'sz002415',
    name: '海康威视',
    pe: 18.96,
    peer: { metric: 'PE', median: 14.88, count: 4 },
  }
  assert.equal(relativeMultiple(x).direction, '溢价')
  assert.match(relativeMultiple(x).statement, /溢价 27.42%/)
  assert.equal(relativeMultiple({ ...x, peer: { ...x.peer, count: 3 } }), null)
  assert.match(requestText('估值', JSON.stringify({ candidates: [x] }), [], false), /溢价 27.42%/)
  assert.equal(
    multipleWarnings('海康威视PE18.96低于同业中位14.88的折扣27.46%，ROE14.99%。', [x]).length,
    1,
  )
  assert.deepEqual(multipleWarnings('海康威视 PE 高于同行中位数，存在溢价。', [x]), [])
  assert.deepEqual(multipleWarnings('若海康威视 PE 低于同行中位，现金流仍需核对。', [x]), [])
  const bank = {
    name: '测试银行',
    symbol: 'sh600100',
    pb: 1.2,
    peer: { metric: 'PB', median: 1.5, count: 10 },
  }
  assert.equal(relativeMultiple(bank).direction, '折价')
  assert.equal(multipleWarnings('测试银行市净率高于行业中位数。', [bank]).length, 1)
})
