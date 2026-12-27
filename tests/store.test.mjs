import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('workspace persists, invalid input is rejected, duplicate notifications and orders are suppressed', async (t) => {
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
  const { defaults } = await import('../shared/engine.mjs')
  await assert.rejects(change({ type: 'cash', cash: -1 }))
  await change({ type: 'position', symbol, category: '股票', qty: 10, cost: 120 })
  await change({ type: 'alert', symbol, op: 'above', threshold: 140 })
  await Promise.all([check(), check()])
  await check()
  assert.equal(db.events.length, 1)
  assert.equal(db.alerts[0].hit, true)
  await change({ type: 'job', symbol, config: { ...defaults, kind: 'hold' } })
  const book = db.jobs[0].book
  assert.equal(book.trades.length, 0)
  book.date = prices.at(-3)[0]
  await check()
  await check()
  assert.equal(book.trades.length, 1)
  assert.equal(book.trades[0].price, 143)
  await change({ type: 'cash', cash: 12345 })
  const again = await import('../server/store.mjs?restart')
  assert.equal(again.db.positions.length, 1)
  assert.equal(again.db.cash, 12345)
  assert.equal(again.db.jobs[0].book.trades.length, 1)
})
