import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { moves } from '../shared/lab/changes.mjs'
import { compareArchived, historyDiff } from '../server/lab/changes.mjs'
import { compareTape, compareLocalSources } from '../server/lab/source-changes.mjs'
import { compareTask } from '../server/lab/change-task.mjs'
import { loadPacket } from '../server/lab/views.mjs'
import { fingerprint } from '../server/lab/archive.mjs'

const packet = loadPacket('reference')
const cases = Object.values(packet.cases).sort((a, b) => a.date.localeCompare(b.date))
const [older, latest] = cases.slice(-2)
const run = packet.summary.run
const near = (x, y, eps = 1e-5) => assert.ok(Math.abs(x - y) <= eps, JSON.stringify({ x, y }))

test('crossed company and peer inputs reconcile both views of every score without altering a frozen packet', () => {
  const hash = fingerprint(packet.cases[older.date])
  const result = moves(older, latest)
  assert.equal(result.reproducible, true)
  assert.equal(result.counts.kept + result.counts.entered, 20)
  assert.equal(result.counts.kept + result.counts.exited, 20)
  assert.equal(result.rows.length, new Set([...older.rows, ...latest.rows].map((r) => r.symbol)).size)
  assert.ok(result.rows.filter((r) => r.split).length > 200)
  for (const r of result.rows) {
    if (r.split) {
      const { ownOnly, peersOnly, own, peers } = r.split
      near(own + peers, r.delta)
      near(
        r.factors.reduce((sum, x) => sum + x.points, 0),
        r.delta,
        0.00005,
      )
      near(own, (ownOnly.score - r.before.score + (r.after.score - peersOnly.score)) / 2)
      near(peers, (peersOnly.score - r.before.score + (r.after.score - ownOnly.score)) / 2)
      assert.ok(ownOnly.rank > 0 && peersOnly.rank > 0)
    } else {
      assert.match(r.reason, /资格/)
      assert.equal(r.delta, undefined)
    }
  }
  assert.equal(fingerprint(packet.cases[older.date]), hash)
  assert.ok(!JSON.stringify(result).includes('outcome'))
})

test('unchanged data have no contribution and insufficient ranking precision cannot create false attribution', () => {
  const same = moves(latest, latest)
  assert.equal(same.counts.entered, 0)
  assert.ok(same.rows.every((r) => !r.split || (r.split.own === 0 && r.split.peers === 0)))
  const broken = structuredClone(latest)
  broken.rows[0].score -= 0.01
  const result = moves(older, broken)
  assert.ok(!result.reproducible)
  assert.ok(result.rows.every((r) => !r.split))
  const mixed = structuredClone(latest)
  mixed.rows[1].symbol = mixed.rows[0].symbol
  assert.throws(() => moves(mixed, latest), /不重复/)
})

function mini() {
  const date = cases[0].date
  return structuredClone({
    summary: {
      periods: packet.summary.periods.slice(0, 1),
      waiting: { periods: packet.summary.waiting.periods.slice(0, 1) },
    },
    cases: { [date]: cases[0] },
  })
}

test('vintage checks separate display-only changes, price revisions and changes affecting ranks, lists or outcomes', () => {
  const a = mini(),
    b = mini(),
    d = cases[0].date
  const row = b.cases[d].rows[0]
  row.name = '后来更名'
  row.industry = '新分类'
  b.cases[d].rows.reverse()
  assert.equal(historyDiff(a, b).state, 'same')
  row.fit -= 0.00001
  const noise = historyDiff(a, b)
  assert.equal(noise.state, 'inputs')
  assert.deepEqual(noise.fields, { fit: 1 })
  assert.equal(noise.listChanges, 0)
  row.selected = false
  row.rank = 21
  row.outcome += 0.001
  b.summary.waiting.periods[0].entry.difference += 0.001
  b.summary.periods[0].gains.primary += 0.001
  const revised = historyDiff(a, b)
  assert.equal(revised.state, 'changed')
  assert.equal(revised.rankingChanges, 1)
  assert.equal(revised.performanceChanges, 1)
  assert.equal(revised.waitChanges, 1)
  assert.deepEqual(revised.changed[0].list, [row.symbol])
  assert.deepEqual(revised.changed[0].outcomes, [row.symbol])
  delete b.cases[d]
  assert.equal(historyDiff(a, b).state, 'incomplete')
})

test('newly mature windows and rolling preview dates are not reported as corrections of the past', () => {
  const a = mini(),
    b = mini(),
    c = structuredClone(cases[1])
  c.preview = true
  for (const r of c.rows) {
    delete r.outcome
    delete r.contribution
    delete r.held
  }
  a.cases[c.date] = c
  b.cases[c.date] = cases[1]
  b.summary.periods.push(packet.summary.periods[1])
  b.summary.waiting.periods.push(packet.summary.waiting.periods[1])
  a.cases[latest.date] = latest
  const result = historyDiff(a, b)
  assert.equal(result.state, 'same')
  assert.equal(result.months, 1)
  assert.deepEqual(result.missingDates, [])
  assert.deepEqual(result.added, [c.date])
  assert.deepEqual(result.waitingAdded, [c.date])
})

test('input comparisons align by date and ignore new data past the common cutoff', () => {
  const tape = {
    symbol: 'sh000911',
    name: '300可选',
    source: 'A',
    actions: [['1900-01-01', 1, null]],
    rows: [
      ['2024-01-02', 10, 50],
      ['2024-01-03', 11, 90],
    ],
  }
  const b = structuredClone(tape)
  b.rows.push(['2024-01-04', 15, 45])
  assert.equal(compareTape(tape, b, '2024-01-03'), null)
  b.rows[0][1] = 10.01
  b.rows[1][2] = 0
  const changed = compareTape(tape, b, '2024-01-03')
  assert.equal(changed.closes, 1)
  assert.equal(changed.returns, 1)
  assert.equal(changed.maxClose, 0.01)
  assert.equal(changed.tradability, 1)
  assert.equal(changed.example.date, '2024-01-02')
  b.rows.shift()
  assert.equal(compareTape(tape, b, '2024-01-03').missing, 1)
})

test('the bundled research supports isolated monthly diagnostics without a local market archive', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qd-vintage-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  assert.equal(compareLocalSources(dir, run, run).state, 'absent')
  assert.throws(() => compareArchived('reference', run, dir), /不同/)
  assert.throws(() => compareTask('../', run, dir), /无效/)
  const task = compareTask('month', run, dir)
  assert.equal(compareTask('month', run, dir), task)
  const change = await task
  assert.equal(change.before, older.date)
  assert.equal(change.after, latest.date)
  assert.equal(change.to.run, run)
  assert.equal(change.history, null)
  assert.equal(change.sources, null)
  assert.equal(change.mode, 'month')
  await assert.rejects(compareTask('month', 'a'.repeat(64), dir), /不可用/)
})

test('one selected company remains the only subject in follow-ups and local version explanations', async () => {
  const { changeBrief, explainStatus } = await import('../shared/lab/change-brief.mjs')
  const { describeLab } = await import('../shared/lab/brief.mjs')
  const { requestText } = await import('../shared/conversations.mjs')
  const report = compareArchived('month', 'reference')
  const change = report.rows.find((x) => x.status === 'exited' && x.split)
  const other = report.rows.find((x) => x.symbol !== change.symbol)
  const lab = changeBrief(report, change.symbol)
  const content = JSON.stringify({ lab })
  const question = requestText('它为什么掉出名单？', content, [], true)
  assert.ok(
    question.includes(change.name) &&
      question.includes(change.symbol) &&
      question.includes('唯一换榜研究对象'),
  )
  assert.ok(!question.includes(other.name) && !question.includes(report.to.checkId))
  assert.ok(!content.includes(report.to.run) && content.length < 4100)
  assert.ok(describeLab(lab).includes(explainStatus(change)))
  assert.throws(() => changeBrief(report, 'missing'), /重新选择/)
})
test('explanations handle interactions instead of always assigning a single cause', async () => {
  const { explainStatus } = await import('../shared/lab/change-brief.mjs')
  const explain = (x, y) =>
    explainStatus({
      before: { selected: false },
      after: { selected: true },
      split: { ownOnly: { selected: x }, peersOnly: { selected: y } },
    })
  assert.match(explain(true, false), /只更新本股/)
  assert.match(explain(false, true), /只更新其他成分/)
  assert.match(explain(true, true), /都足以/)
  assert.match(explain(false, false), /同时更新/)
})

test('two published vintages are usable without raw data and preserve the actual historic diagnosis', async (t) => {
  const { previous } = await import('../server/lab/verification.mjs')
  const { readObject } = await import('../server/lab/archive.mjs')
  const { verificationFor } = await import('../server/lab/verification.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'qd-change-release-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const baseline = loadPacket(previous.proof.run, dir)
  const { version, run: priorId, asOf, ...source } = readObject('docs/validation/previous-cutoff.json')
  assert.deepEqual(verificationFor(baseline, source), baseline.verification)
  assert.deepEqual([version, priorId, asOf], [1, previous.proof.run, previous.proof.asOf])
  const r = compareArchived(previous.proof.run, run, dir)
  assert.ok(r.before < r.after)
  assert.equal(r.mode, 'versions')
  assert.equal(r.sources.state, 'absent')
  assert.equal(r.history.months, 95)
  assert.equal(r.history.sharedRows, 28800)
  assert.deepEqual(r.history.fields, { fit: 3578 })
  assert.equal(r.history.state, 'inputs')
  assert.equal(
    r.history.rankingChanges +
      r.history.listChanges +
      r.history.performanceChanges +
      r.history.waitChanges,
    0,
  )
  assert.deepEqual(r.counts, { entered: 1, exited: 1, kept: 19, other: 279 })
  const stock = r.rows.find((x) => x.symbol === 'sz000651')
  assert.equal(stock.split.ownOnly.selected, false)
  assert.equal(stock.split.peersOnly.selected, true)
  near(stock.split.own, -0.039215)
  near(stock.split.peers, 1.826205)
  const bank = r.rows.find((x) => x.symbol === 'sz002142')
  assert.ok(bank.delta > 0 && bank.before.rank < bank.after.rank && !bank.after.selected)
  assert.throws(() => compareArchived(run, previous.proof.run, dir), /晚于/)
})
