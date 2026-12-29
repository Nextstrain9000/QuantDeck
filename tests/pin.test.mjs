import test from 'node:test'
import assert from 'node:assert/strict'
import { marketAnchor, projectWindow, entryDecision } from '../shared/entry-window.mjs'
import { priceConditions, signal } from '../shared/insight.mjs'
import { createPin, checkPin, pinComplete, forwardPairs } from '../shared/pin.mjs'
import { beginPin, pinService, togglePin, pinSchema } from '../server/pins.mjs'
import { priceSignal, pairedExamples, waitingStudy, firstSignals } from '../shared/waiting.mjs'
import { decisionContext } from '../shared/decision-context.mjs'
import { observationCap, priceRequirements } from '../shared/expectations.mjs'
import { requestText } from '../shared/conversations.mjs'
import { z } from 'zod'

const date = (i) => new Date(Date.UTC(2025, 0, 5 + i)).toISOString().slice(0, 10)
const stamp = (i) => Date.parse(date(i) + 'T16:10:00+08:00')
const symbol = 'sh600519'
const values = Array.from({ length: 70 }, (_, i) => (i < 50 ? 80 + i * 0.36 : 100))
values[69] = 99
const make = (prices = values) => prices.map((price, i) => ({ date: date(i), price, volume: 100 }))
const options = { mode: 'entry', window: 10, limit: null, date: date(69) }
const cnReport = {
  period: '2024-12-31',
  notice: '2025-02-20',
  adjusted: 80,
  operating: 110,
  profit: 90,
  roe: 11,
  growth: 12,
  stale: false,
}
const makeData = (bars, opts = {}) => {
  const now = stamp(bars.length - 1),
    last = bars.at(-1)
  const d = {
    name: '测试',
    symbol,
    currency: 'CNY',
    source: '测试',
    quoteDate: last.date,
    price: last.price,
    reports: [cnReport],
    bridge: { ttm: { profit: 100, adjusted: 80, operating: 120, free: 10 } },
    timing: signal(bars, { fin: cnReport, requiresReport: true }, now),
    ...opts,
  }
  d.anchor = marketAnchor(d, bars)
  return {
    d,
    bars,
    study: { date: last.date, symbol: d.symbol, report: d.reports[0]?.period, filing: { check: {} } },
  }
}
const base = () => makeData(make())
function step(pin, prices, opts = {}) {
  const { d, bars, study } = makeData(make(prices), opts)
  return checkPin(pin, d, study, bars, stamp(bars.length - 1))
}
function start(fields = {}) {
  const { d, study } = base()
  return createPin(d, study, { ...options, ...fields }, 'abc', stamp(69))
}
test('projected intervals match the actual classifier at every tick, including boundaries', () => {
  for (const phase of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    const bars = make(values.map((v, i) => v + 0.9 * Math.sin(i + phase)))
    for (const key of ['entry', 'add']) {
      const price = bars.at(-1).price
      const band = projectWindow(bars, key, price, 2, 0.095)
      for (let k = 8400; k <= 11200; k += 1) {
        const val = k / 100
        const actual = priceConditions([...bars.slice(1), { price: val }])
        const expected = actual[key] && !actual.risk && Math.abs(val / price - 1) < 0.095 - 1e-11
        assert.equal(
          band.possible && val >= band.low && val <= band.high,
          expected,
          key + ' ' + phase + ' ' + k,
        )
      }
    }
  }
})
test('returns tied after an adjustment are not a breakout, and a stretched trend cannot cross', () => {
  const tie = make(values.map((v, i) => (i === 66 ? 99 : i === 69 ? 99 + 5e-13 : v)))
  const a = priceConditions(tie),
    b = priceConditions(tie.map((v) => ({ ...v, price: v.price * 1.329109 })))
  assert.equal(a.add, b.add)
  const rising = make(values.map((_, i) => 100 + i * 0.2))
  assert.match(projectWindow(rising, 'entry', 113.8).reason, /最近三次/)
  assert.equal(projectWindow(rising.slice(2), 'entry', 1), null)
})
test('a future or stale release, zero volume, disagreement and loss override the chart', () => {
  const x = makeData(make([...values, 101]))
  const evaluate = () => entryDecision(x.d, x.study, { now: stamp(70) })
  assert.equal(evaluate().state, 'confirmed')
  x.d.anchor.noTrade = true
  assert.equal(evaluate().state, 'paused')
  x.d.anchor.noTrade = false
  x.study.filing.check.discrepancies = [{}]
  assert.equal(evaluate().state, 'blocked')
  x.study.filing.check = {}
  x.d.bridge.ttm.adjusted = -1
  assert.match(evaluate().issues.join(), /扣非/)
  x.d.reports = [{ ...cnReport, notice: date(72) }]
  assert.match(evaluate().issues.join(), /披露/)
  assert.equal(entryDecision(x.d, x.study, { now: stamp(76) }).state, 'paused')
  assert.equal(entryDecision(x.d, x.study, { now: stamp(68) }).state, 'paused')
})
test('NAV limits use published units and allow no money funds or unknown subscription', () => {
  const bars = make([...values, 101]).map((x) => ({ ...x, nav: x.price * 0.01 }))
  const { d, study } = makeData(bars, {
    symbol: 'f110022',
    fund: { status: '开放申购' },
    reports: [],
    price: 1.01,
  })
  assert.equal(d.anchor.raw, 1.01)
  assert.equal(entryDecision(d, study, { limit: 1.005, now: stamp(70) }).state, 'price')
  d.fund.status = '待核实'
  assert.equal(entryDecision(d, study, { now: stamp(70) }).state, 'blocked')
  d.fund.cash = true
  assert.throws(() => createPin(d, study, { ...options, date: date(70) }, 'abc', stamp(70)))
})
test('at a price alone sends an explanation and never overrides a financial veto', () => {
  const pin = start({ limit: 98 })
  const arrived = step(pin, [...values, 97], { bridge: { ttm: { adjusted: -3, operating: 10 } } })
  assert.equal(arrived.pin.hit, undefined)
  assert.match(arrived.alerts[0].title, /已触价/)
  assert.equal(arrived.pin.status, 'blocked')
  const same = step(arrived.pin, [...values, 97], { bridge: { ttm: { adjusted: -3, operating: 10 } } })
  assert.deepEqual(same.alerts, [])
  assert.equal(same.pin.observations, 1)
})
test('first activation, repeated scans and loss of trend form one immutable thesis', () => {
  const pin = start()
  assert.equal(pin.status, 'watch')
  assert.equal(step(pin, values).alerts.length, 0)
  const next = step(pin, [...values, 101])
  assert.equal(next.pin.hit.date, date(70))
  assert.equal(next.alerts.length, 1)
  assert.equal(step(next.pin, [...values, 101]).alerts.length, 0)
  const lost = step(next.pin, [...values, 101, 97])
  assert.equal(lost.pin.status, 'invalid')
  assert.equal(lost.alerts.length, 1)
  assert.equal(step(lost.pin, [...values, 101, 97, 102]).alerts.length, 0)
  assert.equal(pin.hit, undefined)
  assert.deepEqual(next.pin.origin, pin.origin)
})
test('late arrivals do not backdate results and forward outcomes keep the original common end', () => {
  let p = start()
  const first = makeData(make([...values, 101]))
  p = checkPin(p, first.d, first.study, first.bars, stamp(72)).pin
  assert.equal(p.hit.date, date(70))
  assert.equal(p.hit.seen, date(72))
  const all = make([...values, ...Array.from({ length: 61 }, (_, i) => 101 + i)])
  const result = forwardPairs(p, all, date(130))
  assert.equal(result.start, date(70))
  assert.equal(result.waitStart, date(73))
  assert.equal(result.results[0].end, date(75))
  assert.ok(Math.abs(result.results[0].waited.roi - 100 * (106 / 104 - 1)) < 0.0001)
  assert.deepEqual(
    result.results.map((v) => v.h),
    [5, 20, 60],
  )
  assert.throws(() =>
    forwardPairs(
      { ...p, ...result },
      all.filter((x) => x.date !== date(70)),
      date(130),
    ),
  )
  assert.equal(forwardPairs({ ...p, hit: null }, all, date(75)).results[0].waited.roi, 0)
  assert.deepEqual(
    forwardPairs(
      { ...p, ...result },
      all.map((x) => ({ ...x, price: x.price * 2 })),
      date(130),
    ).results,
    result.results,
  )
})
test('expired alerts are not replayed after offline gaps or same-day revisions', () => {
  const pin = start()
  const late = step(pin, [...values, ...Array(10).fill(99), 101])
  assert.equal(late.pin.status, 'expired')
  assert.equal(late.pin.hit, undefined)
  assert.equal(late.pin.missedChecks, 10)
  const end = step(late.pin, [...values, ...Array(61).fill(101)])
  assert.equal(end.pin.results[0].partial, true)
  assert.ok(pinComplete(end.pin))
  assert.equal(end.alerts.length, 0)
  const was = step(start(), [...values, 99]).pin
  const revised = step(was, [...values, 101])
  assert.equal(revised.pin.hit, undefined)
})
test('with a locked price a rewritten adjusted series suspends the plan', () => {
  const p = start({ limit: 105 })
  const update = step(
    p,
    [...values, 101].map((x) => x * 0.6),
  )
  assert.equal(update.pin.status, 'suspended')
  assert.equal(update.pin.hit, undefined)
  assert.match(update.alerts[0].title, /上限/)
})
test('saved valuation scenario cannot be forged, and changes in the reporting basis suspend it', () => {
  const { d, study } = base()
  const lens = {
    historical: true,
    period: cnReport.period,
    date: options.date,
    price: 99,
    cap: 990,
    base: 100,
    recurring: 80,
    exits: [10, 15, 20],
    metric: 'PE',
  }
  study.lens = lens
  const a = { years: 3, hurdle: 0.08, buffer: 0.1, growth: 0.05, exit: 'low' }
  const cap = observationCap(lens, a)
  const request = { ...options, limit: cap.limit, assumptions: a }
  assert.throws(() => createPin(d, study, { ...request, limit: 101 }, 'abc', stamp(69)))
  const p = createPin(d, study, request, 'abc', stamp(69))
  assert.equal(p.scenario.source, '滚动归母与扣非孰低')
  assert.equal(
    step(p, [...values, 101], { bridge: { ttm: { profit: 100, operating: 100, adjusted: 60 } } }).pin
      .status,
    'suspended',
  )
})

test('historical waits include start day, cap at ten and never let blocked days leak a signal', () => {
  assert.deepEqual(
    firstSignals(2, 50, (i) => (i === 2 ? 'entry' : i === 13 ? 'add' : null)),
    { entry: 2, add: null },
  )
  assert.deepEqual(
    firstSignals(2, 50, (i) => (i === 12 ? 'add' : null)),
    { entry: null, add: 12 },
  )
  const valid = make([...values, 101])
  assert.equal(priceSignal(valid), 'entry')
  valid.at(-1).date = date(103)
  assert.equal(priceSignal(valid), null)
  const data = make(
    Array.from({ length: 480 }, (_, i) => 100 + 3 * Math.sin(i * 0.25) + Math.sin(i * 0.035)),
  )
  const early = waitingStudy(data, date(380))
  assert.deepEqual(early, waitingStudy(data.slice(0, 381)))
  for (let i = 1; i < early.samples.length; i++)
    assert.ok(early.samples[i].now.start > early.samples[i - 1].end)
  const fixed = make(Array(300).fill(100))
  const hold = pairedExamples(fixed, '0-0-0', 0, 300)
  assert.ok(hold.length > 0)
  assert.ok(hold.every((x) => x.entry.start === null && x.entry.gain === 0 && x.add.dd === 0))
})
test('point request rejects forged, unknown and invalid prices at the API boundary', () => {
  const schema = pinSchema(z.string())
  const request = { ...options, type: 'pin', symbol }
  assert.equal(schema.parse(request).window, 10)
  for (const bad of [
    { limit: 0 },
    { limit: Infinity },
    { limit: 1e9 },
    { limit: '9.1' },
    { window: 4 },
    { mode: 'auto' },
    { hit: true },
    { date: 'today' },
  ])
    assert.throws(() => schema.parse({ ...request, ...bad }))
})
test('the server blocks duplicate creation and only an explicit renewal can archive an active plan', async () => {
  const db = { pins: [] }
  const request = { ...options, symbol }
  const attempts = await Promise.allSettled([
    beginPin(db, request, base, stamp(69)),
    beginPin(db, request, base, stamp(69)),
  ])
  assert.equal(attempts.filter((x) => x.status === 'rejected').length, 1)
  const previous = db.pins[0]
  await beginPin(db, { ...request, renew: previous.id, window: 20 }, base, stamp(69))
  assert.equal(db.pins[0].window, 20)
  assert.equal(previous.archived, true)
  assert.equal(previous.enabled, false)
  assert.throws(() => togglePin(previous, true, stamp(70)))
})
test('simultaneous scans are coalesced and delayed requests cannot reactivate a paused or removed pin', async () => {
  const p = start()
  const db = { pins: [p] }
  let count = 0,
    changes = 0,
    notices = 0
  const get = () => {
    count++
    return makeData(make([...values, 101]))
  }
  const check = pinService(
    db,
    () => notices++,
    () => changes++,
    get,
    () => stamp(70),
  )
  await Promise.all([check(), check(), check(true)])
  assert.equal(count, 1)
  assert.equal(changes, 1)
  assert.equal(notices, 1)
  await check(true)
  assert.equal(notices, 1)
  let release
  const delayed = pinService(
    db,
    () => notices++,
    () => changes++,
    () => new Promise((r) => (release = r)),
    () => stamp(71),
  )
  const task = delayed(true)
  togglePin(p, false, stamp(70))
  togglePin(p, true, stamp(71))
  release(makeData(make([...values, 101, 90])))
  await task
  assert.equal(p.status, 'triggered')
  assert.equal(notices, 1)
  const next = delayed(true)
  db.pins = []
  release(makeData(make([...values, 101, 90])))
  await next
  assert.equal(notices, 1)
})
test('later data is quarantined when a report is removed or the observation date rolls back', () => {
  const p = step(start(), [...values, 101]).pin
  const noReport = step(p, [...values, 101, 96], { reports: [] })
  assert.equal(noReport.alerts.length, 0)
  assert.ok(noReport.pin.error)
  assert.equal(noReport.pin.latest.report, cnReport.period)
  const back = step(p, values)
  assert.equal(back.pin.latest.date, p.latest.date)
  assert.equal(back.alerts.length, 0)
})
test('a same-symbol request can override valuation assumptions without changing the captured thesis', () => {
  const { d, study } = base()
  const lens = {
    date: options.date,
    cap: 1000,
    base: 100,
    recurring: 95,
    multiple: 10,
    exits: [9, 10, 11],
  }
  lens.defaults = priceRequirements(lens)
  const scenario = decisionContext(
    d,
    { ...study, lens },
    '回报',
    { customHurdle: { years: 5, hurdle: 0.12 } },
    [],
  )
  assert.equal(scenario.lens.defaults.years, 5)
  assert.equal(lens.defaults.years, 3)
  const inScope = decisionContext(
    d,
    study,
    '什么时候入场？',
    { point: { symbol: 'sz000525', priceCap: 9 }, entryOptions: { mode: 'add', limit: 97 } },
    [start()],
  )
  assert.equal(inScope.pin.symbol, d.symbol)
  assert.equal(inScope.pin.priceCap, null)
  assert.equal(inScope.entry.limit, 97)
  assert.equal(inScope.entry.rule, '回撤企稳')
  const prompt = requestText(
    '什么时候入场？',
    JSON.stringify({
      dossier: d,
      verification: { entryPlan: { current: '暂停判断', cap: 97 } },
      point: { symbol: 'sz000525' },
    }),
    [],
    true,
  )
  assert.ok(prompt.includes('sh600519') && prompt.includes('"cap":97') && !prompt.includes('sz000525'))
  assert.ok(!prompt.includes('"anchor"'))
})

test('an expired, paused or invalidated ceiling cannot leak into a fresh entry question', () => {
  const { d, study } = base()
  const pin = start({ limit: 99 })
  for (const overrides of [
    { enabled: false },
    { status: 'suspended' },
    { status: 'invalid' },
    { status: 'expired' },
    { error: 'no data' },
  ]) {
    const result = decisionContext(d, study, '何时入场？', {}, [{ ...pin, ...overrides }])
    assert.equal(result.entry.limit, null)
    assert.equal(result.pin.priceCap, 99)
    assert.equal(result.pin.monitoring, false)
    assert.equal(decisionContext(d, study, '复核记录', { point: result.pin }, []).entry.limit, null)
  }
})
test('copied valuation ceilings use their own assumptions even on a new entry card', async () => {
  const { sameCap } = await import('../shared/expectations.mjs')
  const { d, study } = base()
  const lens = {
    historical: true,
    price: 100,
    date: options.date,
    period: study.report,
    metric: 'PE',
    cap: 1000,
    base: 100,
    recurring: 95,
    multiple: 10,
    exits: [9, 10, 11],
  }
  const assumptions = { years: 5, hurdle: 0.12, growth: 0.06, exit: 'low', buffer: 0.1 }
  const cap = observationCap(lens, assumptions)
  assert.equal(sameCap(cap, { ...cap }), true)
  assert.equal(sameCap(cap, { ...cap, growth: 0.05 }), false)
  const result = decisionContext(
    d,
    { ...study, lens },
    '分析入场条件',
    { entryOptions: { mode: 'entry', limit: cap.limit, assumptions } },
    [],
  )
  assert.equal(result.lens.defaults.years, 5)
  assert.equal(result.lens.defaults.hurdle, 0.12)
  assert.ok(result.capLine.includes(String(cap.limit)))
})
test('a known older-file conflict is sticky even if the next PDF fetch fails', () => {
  const once = start()
  const x = makeData(make([...values, 101]))
  const stepProof = (pin, state) =>
    checkPin(pin, x.d, { ...x.study, proof: { state, rows: [{}], matched: 0 } }, x.bars, stamp(70)).pin
  const blocked = stepProof(once, 'disputed')
  assert.equal(blocked.status, 'blocked')
  assert.equal(blocked.awaitingProof, true)
  const retry = stepProof(blocked, 'partial')
  assert.equal(retry.status, 'blocked')
  assert.equal(retry.hit, undefined)
  assert.equal(retry.awaitingProof, true)
  assert.match(retry.latest.issues[0], /尚未完成复核/)
  const ok = stepProof(retry, 'verified')
  assert.equal(ok.awaitingProof, false)
  assert.equal(ok.hit, undefined)
})
