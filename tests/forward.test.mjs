import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fingerprint } from '../server/lab/archive.mjs'
import { forwardReport, lockForward, settleForward } from '../server/lab/forward.mjs'
import { series } from '../shared/lab/cross-section.mjs'
import { protocol } from '../shared/lab/protocol.mjs'

const day = 86400000
const now = Date.parse('2026-12-29T19:40:00+08:00')
const clock = (t) => new Date(t).toISOString().slice(0, 10)
const run = fingerprint('registration'),
  latest = fingerprint('later')
const fixture = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qd-fwd-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const summary = { run, asOf: clock(now), protocol, verdict: { summary: '未通过留后检验' } }
  const rows = Array.from({ length: 300 }, (_, i) => ({
    symbol: 'sh' + (600001 + i),
    name: '样本' + i,
    rank: i + 1,
    score: 1 - i / 300,
    close: 10,
    hasPrice: true,
    selected: i < 20,
  }))
  const preview = {
    date: summary.asOf,
    cut: clock(now - day),
    preview: true,
    quality: { pass: true },
    rows,
  }
  const packet = { summary, cases: { [summary.asOf]: preview } }
  const view = () => forwardReport(dir, packet, now)
  return { dir, rows, packet, view, preview }
}
function tape(length = 62, drift = 0.002) {
  const dates = []
  for (let j = 0; dates.length < length; j++) {
    const d = new Date(now + j * day)
    if (![0, 6].includes(d.getUTCDay())) dates.push(clock(d))
  }
  const quotes = (g) =>
    series(
      dates,
      dates.map((d, i) => [d, 10 * (1 + g) ** i, 10 * (1 + g) ** i, 1]),
    )
  const winners = quotes(drift),
    others = quotes(0)
  const stocks = Object.fromEntries(
    Array.from({ length: 300 }, (_, i) => ['sh' + (600001 + i), i < 20 ? winners : others]),
  )
  stocks.sh510300 = quotes(0.001)
  stocks.H00300 = quotes(0.0015)
  return { dates, stocks }
}
const settle = (dir, t) => settleForward(dir, t, latest, now + 150 * day)
test('only the latest complete closed preview can be locked, once per China calendar month', (t) => {
  const { dir, packet, rows, preview, view } = fixture(t)
  assert.equal(view().reason, null)
  assert.throws(() => lockForward(dir, packet, latest, now), /最新/)
  assert.throws(() => lockForward(dir, packet, run, now + day), /工作日/)
  assert.throws(() => lockForward(dir, packet, run, now - day), /工作日/)
  preview.quality.pass = false
  assert.throws(() => lockForward(dir, packet, run, now), /不足/)
  preview.quality.pass = true
  const a = lockForward(dir, packet, run, now)
  rows[0].name = '后来改名'
  const b = lockForward(dir, packet, run, now + 5000)
  assert.deepEqual(a, b)
  assert.match(view().reason, /已锁定/)
  assert.equal(view().records[0].lock.value.picks[0].name, '样本0')
  assert.equal(view().records[0].lock.value.peers.length, 300)
  assert.throws(
    () => lockForward(dir, { ...packet, summary: { ...packet.summary, run: latest } }, latest, now),
    /不能替换/,
  )
})
test('each horizon has an independent receipt, fixed peers and strictly future closing prices', (t) => {
  const { dir, packet, view } = fixture(t)
  lockForward(dir, packet, run, now)
  settle(dir, tape(6))
  assert.equal(view().records[0].marks.length, 0)
  assert.equal(view().records[0].progress.elapsed, 4)
  settle(dir, tape(7))
  const five = view().records[0].marks[0]
  assert.equal(five.value.start, '2026-12-30')
  assert.ok(Math.abs(five.value.gain - (1.002 ** 5 / 1.0015 - 1)) < 1e-9)
  assert.ok(Math.abs(five.value.equal - ((20 * 1.002 ** 5 + 280) / 300 / 1.0015 - 1)) < 1e-9)
  assert.ok(Math.abs(five.value.index - (1.0015 ** 5 - 1)) < 1e-9)
  assert.ok(Math.abs(five.value.tracker - (1.001 ** 5 - 1)) < 1e-9)
  settle(dir, tape(22))
  assert.equal(view().records[0].marks.length, 2)
  settle(dir, tape())
  assert.deepEqual(view().records[0].marks[0], five)
  assert.deepEqual(
    view().aggregate.map((a) => a.wins),
    [1, 1, 1],
  )
  assert.deepEqual(
    view().records[0].marks.map((m) => m.value.h),
    [5, 20, 60],
  )
})
test('premarket lock excludes the registration session itself, even when that close later appears', (t) => {
  const { dir, packet, view } = fixture(t)
  const registration = lockForward(dir, packet, run, now + 14 * 3600000)
  assert.equal(registration.value.day, '2026-12-30')
  settle(dir, tape(8))
  assert.equal(view().records[0].marks[0].value.start, '2026-12-31')
})
test('blocked purchases keep cash and losses remain visible in every mature batch', (t) => {
  const { dir, packet, view } = fixture(t)
  lockForward(dir, packet, run, now)
  const panel = tape(7, -0.01)
  panel.stocks.sh600001 = { ...panel.stocks.sh600001, valid: [1, 0, 1, 1, 1, 1, 1] }
  panel.stocks.sh600002 = {
    ...panel.stocks.sh600002,
    returns: [0, 0.1, -0.01, -0.01, -0.01, -0.01, -0.01],
  }
  settle(dir, panel)
  const event = view().records[0].marks[0].value
  assert.equal(event.blocked.length, 2)
  assert.equal(event.unfilled, 2)
  assert.ok(Math.abs(event.gain - 0.9 * (0.99 ** 5 - 1 - 0.0015)) < 1e-8)
  assert.equal(view().aggregate[0].wins, 0)
  assert.ok(view().aggregate[0].mean < 0)
})
test('revisions, unpriced benchmarks and tampering cannot replace an already settled result', (t) => {
  const { dir, packet, view } = fixture(t)
  lockForward(dir, packet, run, now)
  const panel = tape(7)
  panel.stocks.H00300.valid[3] = 0
  settle(dir, panel)
  assert.match(view().records[0].progress.error, /缺失/)
  assert.deepEqual(view().records[0].marks, [])
  settle(dir, tape(7))
  const a = view().records[0].marks
  settle(dir, tape(22, 0.007))
  assert.deepEqual(view().records[0].marks, a)
  assert.match(view().records[0].progress.error, /修订/)
  const path = join(dir, 'forward', '2026-12.lock.json')
  writeFileSync(path, readFileSync(path, 'utf8').replace('样本0', '人工改动'))
  assert.deepEqual(view().broken, ['2026-12'])
  assert.deepEqual(settle(dir, tape()), ['2026-12'])
  assert.throws(() => lockForward(dir, packet, run, now), /摘要/)
})
