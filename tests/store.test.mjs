import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('workspace persists, invalid input is rejected, duplicate notifications are suppressed', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'quantdeck-test-'))
  process.env.DATA_DIR = dir
  delete process.env.ALERT_WEBHOOK
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const symbol = 'sh600519'
  const prices = Array.from({ length: 45 }, (_, i) => [
    new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10),
    '99',
    String(100 + i),
    '102',
    '98',
    '321',
  ])
  const fakeQuote = [
    '1',
    'example',
    '600519',
    '144',
    '143',
    '140',
    ...Array(24).fill(''),
    '20240214151713',
    '1',
    '0.70',
    '145',
    '138',
  ]
  t.mock.method(globalThis, 'fetch', async (url) =>
    url.includes('/fqkline/')
      ? Response.json({ data: { [symbol]: { day: prices } } })
      : new Response('v_sh600519="' + fakeQuote.join('~') + '";'),
  )
  const { change, db, check } = await import('../server/store.mjs')

  await assert.rejects(change({ type: 'cash', cash: -1 }))
  await assert.rejects(change({ type: 'position', symbol, qty: 1, cost: 1, category: '股票' }))
  await change({ type: 'watch', symbol, add: true })
  await change({ type: 'alert', symbol, op: 'above', threshold: 140 })
  await Promise.all([check(), check()])
  await check()
  assert.equal(db.events.length, 1)
  assert.equal(db.alerts[0].hit, true)
  await assert.rejects(change({ type: 'job', symbol }))
  const again = await import('../server/store.mjs?restart')
  assert.equal(again.db.watch[0], symbol)
  assert.equal(again.db.events.length, 1)
  assert.equal('jobs' in again.db, false)
})
