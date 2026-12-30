import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compareSlice, streamSignals, verifyCutoffs } from '../server/lab/cutoff.mjs'
import { readObject } from '../server/lab/archive.mjs'
import { manifestId, readManifest, savePacket } from '../server/lab/engine.mjs'
import { readVerification, verificationFor, resultId } from '../server/lab/verification.mjs'
import { loadPacket } from '../server/lab/views.mjs'
import { windowFor } from '../shared/lab/timing.mjs'
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'qd-method-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('cutoff comparison ignores future labels only, never changed factor values or targets', () => {
  const actual = {
    signalDate: '2025-01-31',
    preview: false,
    entry: '2025-02-03',
    rows: [{ symbol: 'sz000001', score: 0.42 }],
    targets: { primary: { sz000001: 0.05 } },
  }
  const preview = { ...actual, preview: true, entry: null }
  compareSlice(actual, preview)
  assert.throws(
    () => compareSlice(actual, { ...preview, rows: [{ symbol: 'sz000001', score: 0.43 }] }),
    /sz000001/,
  )
  assert.throws(() => compareSlice(actual, { ...preview, targets: { primary: {} } }), /信号变化/)
})
test('independent chronological classification agrees across suspensions and deadline boundaries', () => {
  const dates = Array.from({ length: 180 }, (_, i) =>
    new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10),
  )
  const tape = {
    valid: dates.map((_, i) => i % 19 !== 0),
    chain: dates.map((_, i) => 100 + Math.sin(i * 0.8) + i * 0.04),
  }
  for (let day = 70; day < 160; day++) {
    for (const length of [0, 1, 5, 10, 15]) {
      const n = day + length
      const expected = windowFor({ dates, stocks: { asset: tape } }, 'asset', day, n)
      const cut = { valid: tape.valid.slice(0, n + 1), chain: tape.chain.slice(0, n + 1) }
      assert.deepEqual(streamSignals(dates.slice(0, n + 1), cut, day, n), expected)
    }
  }
})
test('cancelling stops before any archive read', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    verifyCutoffs({}, {}, undefined, controller.signal),
    (e) => e.name === 'AbortError',
  )
})
test('the bundled receipts identify the actual case data and monthly signal log', () => {
  const p = loadPacket('reference')
  const { version, run, asOf, ...report } = readObject('docs/validation/cutoff.json')
  const result = verificationFor(p, report)
  assert.deepEqual(p.verification, result)
  assert.deepEqual([result.version, result.run, result.asOf], [version, run, asOf])
  assert.throws(() => verificationFor(p, { ...report, entry: report.entry + 1 }), /样本数/)
  const next = { ...p, summary: { ...p.summary, created: 'later' } }
  assert.equal(resultId(next), result.result)
  next.summary.verdict = { state: 'qualified' }
  assert.throws(() => readVerification(next), /不一致/)
})
test('altered manifests and unverified calculations leave the released version untouched', (t) => {
  const dir = temp(t)
  const m = { version: 1, date: '2026-01-01', rule: 'v1', refs: {} }
  const run = manifestId(m)
  mkdirSync(join(dir, 'runs', run), { recursive: true })
  const base = join(dir, 'latest.json')
  writeFileSync(base, 'saved')
  writeFileSync(join(dir, 'runs', run, 'manifest.json'), JSON.stringify({ ...m, date: '2026-01-02' }))
  assert.throws(() => readManifest(dir, run), /清单/)
  assert.throws(() => savePacket(dir, { summary: { run } }, m, null), /复算记录/)
  assert.equal(readFileSync(base, 'utf8'), 'saved')
})
